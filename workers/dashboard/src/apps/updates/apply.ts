import { getApp, updateApp } from "../records/store";
import { sameInstall, sandboxTrust, type InstalledApp, type UpdateState, type VerifiedSummary } from "../records/model";
import { saveHosted } from "../install/install-hosted";
import { asTrust } from "../../../../../packages/app-bundle/src/swbn/identity";
import { bundleHash, identitySummary, type VerifiedBundle } from "../../../../../packages/app-bundle/src/swbn/verify";
import { confirmTrust, hiddenBootFrame } from "../../../../../packages/shell/src/sandbox-frame";
import { bootTarget } from "../../runtime/sandbox/origins";
import { readBundleMeta } from "../../../../../packages/shell/src/bundle-meta";
import { compareReleases } from "../../../../../packages/app-bundle/src/swbn/release";
import { UpdateError, type UpdateEntry } from "../../../../../packages/app-bundle/src/swbn/updates";
import { replaceBundle, verifySigned } from "../install/install-bundle";
import { isHosted } from "../bundles/bytes";
import { readHosted, servedFrom } from "../bundles/hosted";
import { feedUrl, releaseOf, updateMode, type CheckResult } from "./feed";
import { publishedFetch } from "./published";
import { NetworkHeld, checkBundle, checkUpdate } from "./checks";

const STAGE_TIMEOUT_MS = 90_000;

interface Staged {
  hash: string;
  primaryPath: string;
  version: string;
  build?: number;
  identity: VerifiedSummary;
  applied: boolean;
  /** The build the origin now serves (a quick open asks for it), and what the shell keeps for it next. */
  bundleHash?: string;
  trust?: unknown;
  /** The shell's own install checks of the bundle (verifySigned), which the store takes as they are. */
  verified: VerifiedBundle;
  /** The origin that staged it: the app's, placed (src/runtime/sandbox/origins.ts bootTarget). */
  origin: string;
}

/**
 * Runs the sandbox's install checks in the shell (verifySigned: who signed it, against the keys its DID lists now),
 * then hands the bundle to the app's sandbox origin, in a hidden boot page, for its own. With `apply` the origin
 * stores it. The shell checks first because the sandbox may take an update while the DID document can't be read,
 * and the shell would then refuse to store a build the sandbox holds.
 */
async function stage(app: InstalledApp, bundle: ArrayBuffer, apply: boolean): Promise<Staged> {
  const verified = await verifySigned(new Uint8Array(bundle));
  // The origin the app runs on now (placed first), with the salt it needs there (src/runtime/sandbox/origins.ts).
  const { origin, url, key } = await bootTarget(app);
  const copy = bundle.slice(0);
  const answer = await hiddenBootFrame(
    url,
    (post) => post({ type: "alto:stage", bundle: copy, apply, current: releaseOf(app), trust: sandboxTrust(app), ...(key ? { key } : {}) }, [copy]),
    ["alto:staged"],
    {
      timeoutMs: STAGE_TIMEOUT_MS,
      makeError: (code, message) =>
        code === "no-sandbox"
          ? new UpdateError("The app's sandbox did not answer.")
          : new UpdateError(message),
    },
  ).done;
  return { ...(answer as unknown as Omit<Staged, "verified" | "origin">), verified, origin };
}

/**
 * Whether the app's copy may run `bundle`, a signed build of it, asked of the copy's own origin in a hidden boot page
 * (alto:stage, not stored, newer than nothing): the copy keeps which builds it may run (its floor, from each build's
 * alto.minimumBuild, and the build that ran under each number), not the shell. Rejects with the copy's reason.
 */
export async function copyTakes(app: InstalledApp, bundle: ArrayBuffer): Promise<void> {
  const { url, key } = await bootTarget(app);
  const copy = bundle.slice(0);
  await hiddenBootFrame(url, (post) => post({ type: "alto:stage", bundle: copy, apply: false, trust: sandboxTrust(app), ...(key ? { key } : {}) }, [copy]), ["alto:staged"], {
    timeoutMs: STAGE_TIMEOUT_MS,
    makeError: (code, message) => new UpdateError(code === "no-sandbox" ? "The app's sandbox did not answer." : message),
  }).done;
}

/** Downloads `entry` and runs the checks that need no sandbox. */
async function download(app: InstalledApp, entry: UpdateEntry): Promise<ArrayBuffer> {
  const bytes = await publishedFetch("bundle", entry.src);
  await checkBundle(bytes, app, { from: "feed", src: entry.src }, entry);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

/**
 * A late feed answer must never undo a channel change, manual install, or newer queued build. `meta`: the queued
 * build's name and icon, which the app's lists show until it applies (apps/records/model.ts asQueued).
 */
async function queueUpdate(app: InstalledApp, build: NonNullable<UpdateState["pending"]>, meta: { name?: string; icon?: string }, pendingBundle?: InstalledApp["pendingBundle"]): Promise<CheckResult> {
  const pending = { ...build, name: meta.name ?? app.name, icon: meta.icon };
  await updateApp(app.id, { pendingBundle, updates: { pending, available: undefined, lastError: undefined } }, {
    notify: true,
    when: (fresh) => fresh.hash === app.hash && fresh.bundleId === app.bundleId && feedUrl(fresh) === feedUrl(app) &&
      updateMode(fresh) === "auto" && (!fresh.updates?.pending || compareReleases(fresh.updates.pending, pending) < 0),
  });
  return { status: "ready", version: pending.version, build: pending.build };
}

/** Verify now. Only an explicit install, an open or matchBackend may swap the active build. */
export async function apply(app: InstalledApp, entry: UpdateEntry, defer = false): Promise<CheckResult> {
  if (servedFrom(entry.src)) {
    // An app whose bundle is stored here keeps updating where a range read of the build failed: it is downloaded
    // whole, below.
    const moved = await moveHosted(app, entry, defer).catch((error: unknown) => {
      if (isHosted(app) || error instanceof NetworkHeld) throw error;
      return undefined;
    });
    if (moved) return moved;
  }
  const bundle = await download(app, entry);
  return applyBundle(app, bundle, !defer);
}

export async function applyBundle(app: InstalledApp, bundle: ArrayBuffer, applyNow: boolean): Promise<CheckResult> {
  const staged = await stage(app, bundle, applyNow);
  if (!applyNow) return queueUpdate(app, { ...releaseOf(staged), hash: staged.hash }, readBundleMeta(staged.verified.inner), bundle);
  await swapIn(app, bundle, staged);
  return { status: "updated", version: staged.version, build: staged.build };
}

/**
 * Verify the signed head now; when deferred, store only the pending release metadata and apply on next launch.
 */
export async function moveHosted(app: InstalledApp, entry: UpdateEntry, defer: boolean): Promise<CheckResult | undefined> {
  const read = await readHosted(entry.src, app.bundleId, { trust: sandboxTrust(app) });
  const got = releaseOf(read.manifest);
  checkUpdate({ did: read.did, hash: read.hash, release: got, network: read.manifest.network, signed: read.head.signed }, app, { from: "feed", src: entry.src }, entry);
  if (defer) {
    return queueUpdate(app, { ...got, src: entry.src, hash: read.hash }, read);
  }
  await saveHosted(read, app.source ?? { kind: "url", value: entry.src }, { updating: app });
  return { status: "updated", version: got.version, build: got.build };
}

/**
 * Replaces the stored bundle with a staged update the origin now holds. The staging page's origin is the app's, whose
 * code can answer in its place (AUI-888): the shell keeps its own hashes of `bundle`, the identity its own read of the
 * DID confirms (confirmTrust), and quick opens of this build only when the answer names it.
 */
async function swapIn(app: InstalledApp, bundle: ArrayBuffer, staged: Staged) {
  // The copy checked it against its floor and stored it (stage): not asked again.
  const installed = await replaceBundle(app.id, bundle, app.source, { staged: staged.verified, over: app.hash });
  const { hash } = installed;
  const build = await bundleHash(bundle);
  const trust = await confirmTrust(app.bundleId, (await getApp(app.id))?.trust ?? app.trust, asTrust(staged.trust));
  const named = hash && staged.hash === hash && staged.bundleHash === build && trust?.identity;
  await updateApp(
    app.id,
    {
      ...(trust ? { trust } : {}),
      sandbox: named
        ? { origin: staged.origin, hash, primaryPath: staged.primaryPath, identity: identitySummary(trust.identity!) as VerifiedSummary, bundleHash: build }
        : undefined,
      updates: {
        updated: {
          from: app.version,
          fromBuild: app.build,
          version: staged.version,
          build: staged.build,
          at: Date.now(),
        },
        lastError: undefined,
      },
    },
    { notify: true, when: (current) => sameInstall(current, installed) && current.hash === hash && current.bundleId === installed.bundleId },
  );
}
