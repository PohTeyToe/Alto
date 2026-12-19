// Following an app that moved to another DID (AUI-1063). The host (Alto Cloud, workers/cloud/did-moves.ts) commits a
// move once the old DID's document said AltoMovedTo and the new one's AltoMovedFrom (swbn/identity.ts) for 72 hours;
// this shell trusts what it commits, as it trusts the host that serves it. Pending moves change nothing here: App info
// only shows them (moveStatus).
//
// Each committed move whose `from` is an installed app's DID is followed, at most one app at a time per tab and one hop
// per scan, resumably (InstalledApp.moving says one is under way). The old copy is placed first (origins.ts bootTarget),
// so the carry reads the origin it runs on: one still on its legacy label is carried to its new one (relabel) first, and
// until that succeeds the move waits for the next scan.
//   1. the new DID's newest build, from the feed its document names, checked as signed by the new DID (verifySigned);
//   2. staged on the new DID's origin for this Alto (newPlacement), which checks it again;
//   3. the app's data carried there from its old origin (the boot page's alto:carry, workers/sandbox/src/carry.ts):
//      copied, then checked all there, while the old copy keeps it;
//   4. only then the record switches (replaceBundle: its DID, origin and source; its id, place on Home and live files
//      stay), with this device's grants, scopes and live files moved to the new DID, and `movedFrom` and the old copy's
//      origin (formerOrigins) kept so removing the app erases the old copy too.
// Anything failing before 4 leaves the app as it was, on its old DID, and the next scan tries again.
//
// While a follow runs it holds the Web Lock moveLock(app id), across this Alto's tabs and windows, and every open of the
// app waits on it (sandbox.ts launch, afterMove), then opens the app as the follow left it: nothing it writes during the
// carry is left on the origin it leaves. The old copy also refuses the carry while any page of it is open
// (workers/sandbox/src/carry.ts), which covers a frame that was open before the follow started.
//
// An app with a cloud backend needs nothing more here: once the move commits, Alto Cloud runs the new DID on the old
// one's LiveWorkers, store and Drive entries (workers/cloud/did-alias.ts), before any device hears of it.
//
// Not followed yet: an app pinned to a key (the person narrowed it to that key's builds), and one running now (what it
// writes meanwhile would stay behind).
import { getApp, listApps, replaceBundle, updateApp, verifySigned, type AppSummary, type FormerOrigin, type InstalledApp } from "./apps";
import { pinOf } from "./app-source";
import { runningApps } from "./logs";
import { bootTarget, newPlacement, onLegacyLabel, runsOn } from "./origins";
import { hiddenBootFrame } from "./sandbox-frame";
import { moveDeviceGrants } from "./permissions";
import { moveLiveFiles } from "./live-files";
import { canMoveFrom, movedToFromDidDocument, readDidDocument, updateFeedsFromDidDocument } from "./swbn/identity";
import { parseUpdateManifest, pickUpdate } from "./swbn/updates";
import { DEV_ORIGINS } from "./remote-apps";

/** An app's move, as the host says it stands (workers/cloud/did-moves.ts DidMove). */
export interface DidMove {
  from: string;
  to: string;
  state: "pending" | "committed" | "cancelled";
  proof?: string;
  since: number;
  checkedAt: number;
  /** Pending: when it commits if both documents keep pointing. Committed or cancelled: when it did. */
  at: number;
  why?: string;
}

const MOVES_URL = "/api/cloud/did-moves";

/** The committed moves, by old DID. */
async function committedMoves(): Promise<Map<string, DidMove>> {
  const res = await fetch(MOVES_URL, { credentials: "omit" });
  if (!res.ok) throw new Error(`The host answered ${res.status}.`);
  const { moves } = (await res.json()) as { moves?: DidMove[] };
  return new Map((Array.isArray(moves) ? moves : []).filter((m) => m?.state === "committed").map((m) => [m.from, m]));
}

/**
 * Where `did`'s move stands, for App info. Its document is read here, in the browser; only one that says AltoMovedTo
 * is asked of the host (which reads both documents again first), so the host learns nothing of apps that aren't moving.
 * Otherwise a committed move from the public list. Undefined: no move, or nobody can say now.
 */
export async function moveStatus(did: string): Promise<DidMove | undefined> {
  if (!canMoveFrom(did)) return undefined;
  const doc = await readDidDocument(did);
  if (doc.doc === undefined || !movedToFromDidDocument(doc.doc, did)) return (await committedMoves().catch(() => undefined))?.get(did);
  const res = await fetch(`${MOVES_URL}?from=${encodeURIComponent(did)}`, { credentials: "omit" }).catch(() => undefined);
  if (!res?.ok) return undefined;
  const move = ((await res.json()) as { move?: DidMove | { state: "none" } | null }).move;
  return move && move.state !== "none" ? move : undefined;
}

/** Why this app doesn't follow a committed move now, or undefined when it does. */
export function holdsBack(app: InstalledApp, running: readonly string[]): string | undefined {
  if (app.remote) return "an app from a URL has no DID";
  if (pinOf(app.source)) return "it's pinned to its key";
  if (running.includes(app.id)) return "it's open";
  return undefined;
}

/** The Web Lock a follow holds for the app `id`, which its opens wait on. */
const moveLock = (id: string) => `alto:did-move:${id}`;

/**
 * `app` as it should open: at once when no follow of it is running in any tab; else once that follow is done, read again
 * (it may run as its new DID now).
 */
export async function afterMove<T extends { id: string }>(app: T, read: (id: string) => Promise<T | undefined>): Promise<T> {
  if (!navigator.locks) return app;
  const free = await navigator.locks.request(moveLock(app.id), { mode: "shared", ifAvailable: true }, (lock) => !!lock);
  if (free) return app;
  return navigator.locks.request(moveLock(app.id), { mode: "shared" }, async () => (await read(app.id)) ?? app);
}

/** How often a tab reads the committed moves. */
export const MOVES_EVERY_MS = 6 * 60 * 60 * 1000;

/** Follows every committed move of an app installed here (the comment at the top). Never throws. */
export async function followMoves(): Promise<void> {
  const moves = await committedMoves().catch(() => undefined);
  if (!moves) return;
  const running = runningApps();
  const apps = await listApps().catch(() => [] as AppSummary[]);
  for (const summary of apps) {
    const move = summary.moving ?? moves.get(summary.bundleId);
    const app = move && (await getApp(summary.id));
    if (!move || !app || holdsBack(app, running)) continue;
    // The new DID installed here already, as an app of its own: its copy has run, and isn't this one's to overwrite.
    if (summary.bundleId !== move.to && apps.some((a) => a.bundleId === move.to)) continue;
    // One tab at a time per app; another tab's follow finishes it. Opens of the app in any tab wait on the lock.
    await navigator.locks
      .request(moveLock(app.id), { ifAvailable: true }, async (lock) => {
        if (lock) await follow(app.id, move.from, move.to, move.proof);
      })
      .catch(() => {});
  }
}

/** Follows the app `id` from `from` to `to` (steps 1-4 at the top). Records a failure on the app and returns. */
async function follow(id: string, from: string, to: string, proof: string | undefined): Promise<void> {
  const stored = await getApp(id);
  if (!stored || from === to) return;
  // Switched already, and stopped before what this device keeps by DID moved: that, then done.
  if (stored.bundleId === to) return finish(id, from, to);
  if (stored.bundleId !== from) return updateApp(id, { moving: undefined }, { notify: true });
  const moving = { from, to, ...(proof ? { proof } : {}) };
  await updateApp(id, { moving }, { when: (a) => a.bundleId === from });
  try {
    // 0. The old copy, where it runs now: its data and key are there.
    const old = await bootTarget(stored);
    const app = old.app;
    if (await onLegacyLabel(app)) throw new Error("Its data is still on its legacy label: it moves once that's carried to its new one.");
    // 1. The new DID's newest build.
    const doc = await readDidDocument(to);
    if (!doc.reached) throw new Error(`Couldn't read ${to}'s document.`);
    const feed = updateFeedsFromDidDocument(doc.doc, to)[0];
    if (!feed) throw new Error(`${to}'s document names no update feed.`);
    const { publishedFetch } = await import("./updates");
    const listed = parseUpdateManifest(JSON.parse(new TextDecoder().decode(await publishedFetch("manifest", feed))), feed, DEV_ORIGINS);
    const entry = pickUpdate(listed, undefined);
    if (!entry) throw new Error(`${to}'s feed lists no build.`);
    const bytes = await publishedFetch("bundle", entry.src);
    const verified = await verifySigned(bytes);
    if (verified.identity.id !== to) throw new Error(`${to}'s feed serves a build signed as ${verified.identity.id}.`);
    const bundle = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    // 2. Staged on the new DID's origin, which checks it again.
    const next = { ...app, bundleId: to, ...(await newPlacement({ bundleId: to, remote: undefined })) };
    const { url, key } = await bootTarget(next);
    const copy = bundle.slice(0);
    await hiddenBootFrame(url, (post) => post({ type: "alto:stage", bundle: copy, apply: true, trust: {}, ...(key ? { key } : {}) }, [copy]), ["alto:staged"], { timeoutMs: 90_000 }).done;
    // 3. The data, from the old copy to the new one: copied, then checked there.
    const fromKey = old.key;
    await hiddenBootFrame(
      url,
      (post) => post({ type: "alto:carry", to, from, ...(key ? { key } : {}), ...(fromKey ? { fromKey } : {}), ...(proof ? { proof } : {}) }),
      ["alto:carried"],
      { timeoutMs: 180_000 },
    ).done;
    // 4. The switch: the record, then what this device keeps by DID.
    await replaceBundle(id, bundle, app.source?.kind === "did" ? { kind: "did", value: to } : app.source, verified);
    await finish(id, from, to, { runsOn: runsOn(app), bundleId: from, ...(fromKey ? { key: fromKey } : {}) });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await updateApp(id, { moving: { ...moving, error: message } }, { notify: true, when: (a) => a.bundleId === from });
  }
}

/**
 * Step 4's rest, once the record names `to`: this device's grants and live files follow, and the old copy is noted
 * (`former`: its origin, unless a follow cut short after the switch left that unknown; formerOriginsOf finds it then).
 */
async function finish(id: string, from: string, to: string, former?: FormerOrigin): Promise<void> {
  await moveDeviceGrants(from, to);
  await moveLiveFiles(id, to);
  const app = await getApp(id);
  const formerOrigins = former ? [...(app?.formerOrigins ?? []), former] : app?.formerOrigins;
  await updateApp(id, { moving: undefined, movedFrom: from, formerOrigins }, { notify: true });
}
