// OS-level updates for installed apps. The formats and rules are in
// swbn/updates.ts; this file schedules checks and applies updates.
//
// An app takes part when its signed manifest names an update manifest
// (appos.update). Other apps (made here, dev apps, did:key apps without
// one) update only by being installed or pushed again.
//
// Check: fetch updates.json through the app's own sandbox origin
// (/__appos/fetch-update, see sandbox/api.ts), pick the highest version
// above the installed one. Then, by the app's setting:
//   auto (default)  download it and apply it;
//   ask             show "Update available" in App info and a badge;
//   off             never check (a manual check still offers it).
// Apply: the bundle goes to the app's sandbox origin in a hidden boot page
// (appos:stage), which runs the install checks (signature, the DID's keys,
// key pins and rotation, label, a version above the installed one). Only
// then does appOS store it. A closed app is swapped now; an open one keeps
// running, and the update is applied the next time it opens. Any failure
// keeps the installed version and is shown in App info. Data is never
// erased: an update signed by an unpinned key fails instead of offering a
// takeover.
//
// When: on app open, every CHECK_INTERVAL_MS while appOS is open, and
// "Check for updates" in App info.
import {
  getApp,
  listApps,
  replaceBundle,
  sha256Hex,
  updateApp,
  type AppSummary,
  type InstalledApp,
  type VerifiedSummary,
} from "./apps";
import { SANDBOX_FLAGS, sandboxOrigin } from "./sandbox";
import { isSigned, parseSignedBundle, verifySignatures } from "./swbn/integrity";
import { readManifest } from "./swbn/manifest";
import {
  UpdateError,
  checkUpdateUrl,
  compareVersionStrings,
  devUpdateOrigins,
  parseUpdateManifest,
  pickUpdate,
  type UpdateEntry,
  type UpdateMode,
} from "./swbn/updates";
import { getTabs } from "./tabs";

/** Local feeds a dev dashboard also follows (production: none). */
const DEV_ORIGINS = import.meta.env.DEV
  ? devUpdateOrigins(import.meta.env.VITE_APPOS_DEV_UPDATE_ORIGINS as string | undefined)
  : [];

export const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
/** How often the scheduler looks for apps that are due a check. */
const SCAN_MS = 15 * 60 * 1000;
/** The first scan waits this long after appOS loads. */
const FIRST_SCAN_MS = 5000;
const STAGE_TIMEOUT_MS = 90_000;

export type CheckResult =
  | { status: "skipped" }
  | { status: "none" }
  | { status: "available"; version: string }
  | { status: "ready"; version: string }
  | { status: "updated"; version: string }
  | { status: "failed"; error: string };

export function updateMode(app: Pick<AppSummary, "updates">): UpdateMode {
  return app.updates?.mode ?? "auto";
}

/** True if the app lists an update manifest, so appOS updates it. */
export function takesUpdates(app: Pick<AppSummary, "updateUrl">): boolean {
  return typeof app.updateUrl === "string";
}

export async function setUpdateMode(id: string, mode: UpdateMode): Promise<void> {
  await updateApp(id, { updates: { mode } }, { notify: true });
  // Switching to auto installs what was only offered.
  if (mode === "auto") {
    const app = await getApp(id);
    if (app?.updates?.available) void installUpdate(id);
  }
}

function message(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

/** Fills version/updateUrl for apps installed before they were recorded. */
async function withManifest(app: InstalledApp): Promise<InstalledApp> {
  if ("version" in app && "updateUrl" in app) return app;
  let version: string | undefined;
  let updateUrl: string | undefined;
  try {
    const m = readManifest(parseSignedBundle(new Uint8Array(app.bundle)).bundle);
    version = m.version;
    updateUrl = m.update;
  } catch {
    // Not readable; treat as an app without updates.
  }
  await updateApp(app.id, { version, updateUrl });
  return { ...app, version, updateUrl };
}

async function proxyFetch(app: InstalledApp, type: "manifest" | "bundle", url: string): Promise<Response> {
  const endpoint = `${sandboxOrigin(app.key)}/__appos/fetch-update?type=${type}&url=${encodeURIComponent(url)}`;
  let res: Response;
  try {
    res = await fetch(endpoint, { credentials: "omit", cache: "no-store" });
  } catch (error) {
    throw new UpdateError(`Could not reach the update server: ${message(error)}`);
  }
  if (!res.ok) {
    const detail = await res
      .json()
      .then((j: { error?: unknown }) => (typeof j?.error === "string" ? j.error : undefined))
      .catch(() => undefined);
    throw new UpdateError(detail ?? `The update proxy answered ${res.status}.`);
  }
  return res;
}

interface Staged {
  hash: string;
  primaryPath: string;
  version: string;
  identity: VerifiedSummary;
  applied: boolean;
}

/**
 * Hands a bundle to the app's sandbox origin, in a hidden boot page, for
 * the install checks. With `apply` the origin stores it.
 */
function stage(app: InstalledApp, bundle: ArrayBuffer, apply: boolean): Promise<Staged> {
  const origin = sandboxOrigin(app.key);
  return new Promise((resolve, reject) => {
    const iframe = document.createElement("iframe");
    iframe.setAttribute("sandbox", SANDBOX_FLAGS);
    iframe.setAttribute("aria-hidden", "true");
    iframe.tabIndex = -1;
    iframe.className = "appos-update-frame";
    iframe.style.display = "none";
    let settled = false;
    const finish = (error?: Error, value?: Staged) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      window.removeEventListener("message", onMessage);
      iframe.remove();
      if (error) reject(error);
      else resolve(value!);
    };
    const timer = setTimeout(() => finish(new UpdateError("The app's sandbox did not answer.")), STAGE_TIMEOUT_MS);
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== origin || event.source !== iframe.contentWindow) return;
      const data = event.data as { type?: string; message?: string; code?: string } & Partial<Staged>;
      if (data?.type === "appos:ready") {
        const copy = bundle.slice(0);
        iframe.contentWindow?.postMessage(
          { type: "appos:stage", bundle: copy, apply, current: app.version },
          origin,
          [copy],
        );
      } else if (data?.type === "appos:staged") {
        finish(undefined, data as Staged);
      } else if (data?.type === "appos:error") {
        const error = new UpdateError(data.message ?? "The sandbox refused the update.");
        if (data.code === "keys-changed") {
          error.message += " (Install the new version by hand to replace the app.)";
        }
        finish(error);
      }
    };
    window.addEventListener("message", onMessage);
    iframe.src = `${origin}/__appos/boot.html`;
    document.body.append(iframe);
  });
}

/** Downloads `entry` and runs the checks that need no sandbox. */
async function download(app: InstalledApp, entry: UpdateEntry): Promise<ArrayBuffer> {
  const bundle = await (await proxyFetch(app, "bundle", entry.src)).arrayBuffer();
  const bytes = new Uint8Array(bundle);
  if (!isSigned(bytes)) throw new UpdateError(`${entry.src} is not a signed bundle (.swbn).`);
  const signed = parseSignedBundle(bytes);
  if (signed.webBundleId !== app.bundleId) {
    throw new UpdateError(`The update is signed as ${signed.webBundleId}, not ${app.bundleId}.`);
  }
  await verifySignatures(signed);
  const version = readManifest(signed.bundle).version ?? "0";
  if (version !== entry.version) {
    throw new UpdateError(`The update manifest says ${entry.version}, but the bundle is version ${version}.`);
  }
  if (compareVersionStrings(version, app.version ?? "0") <= 0) {
    throw new UpdateError(`Version ${version} is not newer than ${app.version ?? "0"}.`);
  }
  return bundle;
}

/** Downloads, verifies and applies (or queues) one update. */
async function apply(app: InstalledApp, entry: UpdateEntry): Promise<CheckResult> {
  const bundle = await download(app, entry);
  const open = getTabs().includes(app.id);
  const staged = await stage(app, bundle, !open);
  if (open) {
    await updateApp(
      app.id,
      {
        pendingBundle: bundle,
        updates: { pending: { version: staged.version, hash: staged.hash }, available: undefined, lastError: undefined },
      },
      { notify: true },
    );
    return { status: "ready", version: staged.version };
  }
  await swapIn(app, bundle, staged);
  return { status: "updated", version: staged.version };
}

/** Replaces the stored bundle with a staged update the origin now holds. */
async function swapIn(app: InstalledApp, bundle: ArrayBuffer, staged: Staged) {
  await replaceBundle(app.id, bundle, app.source);
  await updateApp(
    app.id,
    {
      hash: staged.hash,
      sandbox: {
        origin: sandboxOrigin(app.key),
        hash: staged.hash,
        primaryPath: staged.primaryPath,
        identity: staged.identity,
      },
      updates: {
        updated: { from: app.version, version: staged.version, at: Date.now() },
        lastError: undefined,
        available: undefined,
        pending: undefined,
      },
    },
    { notify: true },
  );
}

const running = new Map<string, Promise<CheckResult>>();

/** One update operation per app at a time; a second call joins the first. */
function once(id: string, fn: () => Promise<CheckResult>): Promise<CheckResult> {
  const current = running.get(id);
  if (current) return current;
  const next = fn().finally(() => running.delete(id));
  running.set(id, next);
  return next;
}

async function recordFailure(id: string, error: unknown): Promise<CheckResult> {
  const text = message(error);
  await updateApp(id, { updates: { lastError: text, lastCheck: Date.now() } }, { notify: true }).catch(() => {});
  return { status: "failed", error: text };
}

/**
 * Checks one app for an update. `manual` checks even when updates are off,
 * and then only offers what it finds.
 */
export function checkForUpdate(id: string, { manual = false }: { manual?: boolean } = {}): Promise<CheckResult> {
  return once(id, async () => {
    const stored = await getApp(id);
    if (!stored) return { status: "skipped" };
    const app = await withManifest(stored);
    const mode = updateMode(app);
    if (!app.updateUrl || (mode === "off" && !manual)) return { status: "skipped" };
    try {
      const url = checkUpdateUrl(app.updateUrl, DEV_ORIGINS);
      if (typeof url === "string") throw new UpdateError(`The app's update URL is not allowed: ${url}.`);
      const res = await proxyFetch(app, "manifest", url.href);
      const entries = parseUpdateManifest(await res.json(), url.href, DEV_ORIGINS);
      await updateApp(id, { updates: { lastCheck: Date.now(), lastError: undefined } });
      const best = pickUpdate(entries, app.version);
      if (!best) {
        await updateApp(id, { updates: { available: undefined } }, { notify: true });
        return { status: "none" };
      }
      const pending = app.updates?.pending;
      if (pending && compareVersionStrings(pending.version, best.version) >= 0) {
        return { status: "ready", version: pending.version };
      }
      if (mode !== "auto") {
        await updateApp(id, { updates: { available: best } }, { notify: true });
        return { status: "available", version: best.version };
      }
      return await apply(app, best);
    } catch (error) {
      return recordFailure(id, error);
    }
  });
}

/**
 * Installs a newer bundle the app already has in hand (from the appOS cloud
 * by hash: "Update to join", or a share link's build). Same checks as a feed
 * update: signed as this app, a higher version, then the sandbox's install
 * checks. Applied now; an open tab reloads with it.
 */
export function installVerifiedUpdate(id: string, bundle: ArrayBuffer): Promise<CheckResult> {
  return once(id, async () => {
    const app = await getApp(id);
    if (!app) return { status: "skipped" };
    try {
      const bytes = new Uint8Array(bundle);
      if (!isSigned(bytes)) throw new UpdateError("Not a signed bundle (.swbn).");
      const signed = parseSignedBundle(bytes);
      if (signed.webBundleId !== app.bundleId) {
        throw new UpdateError(`The update is signed as ${signed.webBundleId}, not ${app.bundleId}.`);
      }
      await verifySignatures(signed);
      const version = readManifest(signed.bundle).version ?? "0";
      if (compareVersionStrings(version, app.version ?? "0") <= 0) {
        throw new UpdateError(`Version ${version} is not newer than ${app.version ?? "0"}.`);
      }
      const staged = await stage(app, bundle, true);
      await swapIn(app, bundle, staged);
      return { status: "updated", version: staged.version };
    } catch (error) {
      return recordFailure(id, error);
    }
  });
}

/** Installs the update App info offers ("ask" mode or a manual check). */
export function installUpdate(id: string): Promise<CheckResult> {
  return once(id, async () => {
    const app = await getApp(id);
    const entry = app?.updates?.available;
    if (!app || !entry) return { status: "none" };
    try {
      return await apply(await withManifest(app), entry);
    } catch (error) {
      return recordFailure(id, error);
    }
  });
}

/**
 * The app to launch. A verified update that waited for the app to close is
 * applied first; if the sandbox refuses it now, the installed version runs
 * and App info says why.
 */
export async function appForLaunch(id: string): Promise<InstalledApp | undefined> {
  // A check may hold the app's lock; wait for it, then apply.
  for (let attempt = 0; attempt < 3; attempt++) {
    const app = await getApp(id);
    if (!app?.pendingBundle || !app.updates?.pending) return app;
    await once(id, async () => {
      const fresh = await getApp(id);
      if (!fresh?.pendingBundle) return { status: "none" };
      const bundle = fresh.pendingBundle;
      try {
        const staged = await stage(fresh, bundle, true);
        await swapIn(fresh, bundle, staged);
        return { status: "updated", version: staged.version };
      } catch (error) {
        await updateApp(id, { pendingBundle: undefined, updates: { pending: undefined } });
        return recordFailure(id, error);
      }
    });
  }
  return getApp(id);
}

/** Checks every app that takes updates and is due, now and periodically. */
export function startUpdateChecks(): () => void {
  // Test hooks (e2e): turn the scan off, or make the interval short.
  const hooks = globalThis as { __apposUpdateScan?: boolean; __apposUpdateIntervalMs?: number };
  if (hooks.__apposUpdateScan === false) return () => {};
  const interval = hooks.__apposUpdateIntervalMs ?? CHECK_INTERVAL_MS;
  let stopped = false;
  const scan = async () => {
    const apps = await listApps().catch(() => [] as AppSummary[]);
    for (const app of apps) {
      if (stopped) return;
      const due = Date.now() - (app.updates?.lastCheck ?? 0) >= interval;
      // Apps installed before updates existed have no updateUrl field yet.
      const unknown = !("updateUrl" in app);
      if (due && (takesUpdates(app) || unknown) && updateMode(app) !== "off") {
        await checkForUpdate(app.id);
      }
    }
  };
  const first = setTimeout(() => void scan(), Math.min(FIRST_SCAN_MS, interval));
  const timer = setInterval(() => void scan(), Math.min(SCAN_MS, interval));
  return () => {
    stopped = true;
    clearTimeout(first);
    clearInterval(timer);
  };
}

/** An open's check waits this long, so it never competes with the launch. */
const OPEN_CHECK_DELAY_MS = 2000;

/** Called when an app is opened (a new tab, not selecting an open one). */
export function checkOnOpen(id: string) {
  setTimeout(() => void checkForUpdate(id), OPEN_CHECK_DELAY_MS);
}

/** Text for App info's update status. */
export function updateStatus(app: AppSummary): string | undefined {
  const u = app.updates;
  if (!takesUpdates(app)) return undefined;
  if (u?.pending) return `Update ready: ${u.pending.version}. It applies the next time ${app.name} opens.`;
  if (u?.available) return `Update available: ${u.available.version}.`;
  if (u?.lastError) {
    return `Last check: failed${u.lastCheck ? ` ${new Date(u.lastCheck).toLocaleString()}` : ""} — ${u.lastError}`;
  }
  if (u?.lastCheck) return `Last check: ${new Date(u.lastCheck).toLocaleString()}, up to date.`;
  return "Not checked yet.";
}
