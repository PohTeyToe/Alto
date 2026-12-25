// Moving the apps made on this device before Dec 19, 2026 to a new key (AUI-1139). Such an app is an Ed25519 did:key,
// signed by a key this browser holds; new ones are P-384. A did:key is its key, so a new key is a new DID, on another
// origin: the app moves there with its data, as one that moved to another DID does (did-moves.ts). One nothing outside
// this device knows of moves on this device alone: nothing is posted anywhere, and no one waits.
//
// One app at a time, soon after Alto opens and on each scan after (updates.ts), under the app's moveLock, so no tab
// opens the app meanwhile:
//   1. a new key is made, and kept in one write with `moving` on the app's record: the op the old key signed, which the
//      new key countersigned (identity.ts MoveOp ack). A try cut short goes on with the same key;
//   2. the installed build is signed again as the new did:key, its next build, and staged on that DID's origin;
//   3. the data is carried there and checked to be all there (workers/sandbox/src/carry.ts), the old copy keeping it;
//   4. the new copy's boot page opens what it stores, up to the point where the app's own page would load;
//   5. only then the app's record switches (replaceBundle), then what this device keeps by DID (finish).
// Anything that fails, or a page that closes, before 5 leaves the app on its old DID, key and data, as it was; what the
// new origin got is erased, or, cut short, replaced by the next try. The old copy's data stays until the app is removed.
// The old key goes only once the app has opened as its new DID (retireKeys).
//
// One the cloud or the person's account keeps something for under its DID ("cloud") moves in the cloud first
// (throughCloud): this device sends its build signed as the new did:key, where the cloud has builds of the app, then the
// op, and sends the build again whenever the app here has another. Alto's cloud holds the move for 72 hours, in which its
// maker can stop it on any of their devices, and commits it once this browser says it still has the new key
// (workers/cloud/own-moves.ts); it then keeps the app's data for both DIDs (did-alias.ts). Only then steps 2 to 5 run here.
// The person's other devices, and the people its files are shared with, are told once it is through, and follow with the
// cloud's build (did-moves.ts); nobody else is.
//
// Not moved (holdsBack): an app whose key isn't here, which nothing here can sign for; one with files on a host other than
// the Alto cloud, which keeps them under its old DID; and one the cloud has only permissions for and no build of, as the
// person's other devices would have no build to follow with.
import { getApp, listApps, movedFromOf, replaceBundle, updateApp, verifySigned, type AppSummary, type InstalledApp } from "./apps";
import { utcDay } from "./ai-spend";
import { ensureUploaded, latestCloudBundleOrThrow, loadAccount } from "./cloud";
import { APPS, KEYS, META, done, req, transaction } from "./db";
import { listDevApps, moveReleaseKey } from "./dev-store";
import { appsElsewhere, carryOver, cloudBuild, finish, moveLock, type DidMove } from "./did-moves";
import { KEY_MOVES_ON } from "./key-moves-on";
import { bringMove, ownMoves } from "./own-moves";
import { fileShellCount, fileShellError } from "./error-filing";
import { freeEverywhere } from "./let-go";
import { liveFilesOf } from "./live-files";
import { bootTarget, newPlacement, onLegacyLabel } from "./origins";
import { removalOf } from "./remove-app";
import { hiddenBootFrame } from "./sandbox-frame";
import { deleteKey, getSigner, hasKey, newSigningKey, signBuild, signSameBuild, signerOf } from "./signing";
import { sha256Hex } from "./swbn/digest";
import { parseDid, signMoveConfirm, signMoveOp, type MoveOp } from "./swbn/identity";
import { namedBundle } from "./swbn/integrity";
import { ERASE_PATH } from "../../../sandbox/src/config";

/** Whether `did` is an Ed25519 did:key, as every app made on a device was before Dec 19, 2026. */
export const onOldKey = (did: string): boolean => {
  const d = parseDid(did);
  return d?.method === "key" && d.key.type === "ed25519";
};

/** How long after a try failed the next one is: a failed carry may have taken minutes, with the app's opens waiting. */
const RETRY_MS = 24 * 60 * 60 * 1000;

/**
 * Why an app on an old key stays on it now: its key isn't here ("no-key"), something outside this device is kept under
 * its DID ("cloud"; as why it stays, once throughCloud was asked: that can't move there now), nobody could say whether
 * ("unknown"), it has another build waiting ("busy"), the cloud holds its move for its 72 hours ("waiting"), another
 * browser brought its move ("elsewhere"), or its maker stopped it ("stopped").
 */
export type Hold = "no-key" | "cloud" | "unknown" | "busy" | "waiting" | "elsewhere" | "stopped";

/** How long asking outside this device may take, all of it. */
const ASK_MS = 15_000;

/** Why each app stayed at its last scan in this tab, by app id: what the daily count says. */
const holds = new Map<string, Hold>();

/** Apps known to have something in the cloud, by DID: that doesn't go away, so a tab asks once. */
const inCloud = new Set<string>();

export async function holdsBack(app: InstalledApp): Promise<Hold | undefined> {
  if (!(await hasKey(app.bundleId))) return "no-key";
  const kept = await keptElsewhere(app);
  if (kept) return kept;
  return app.pendingBundle || app.bundleUrl ? "busy" : undefined;
}

/** The holds of what is kept outside this device. */
type Elsewhere = "cloud" | "unknown";

/**
 * What stops a move at its last check, just before the switch. The next scan looks again, which first asks outside this
 * device without the lock: it holds the app back while that stays so, and copies nothing again.
 */
const LATE: Record<Elsewhere, string> = {
  cloud: "Something of it went to the cloud meanwhile.",
  unknown: "Alto couldn't check whether it has anything in the cloud.",
};

/** Whether anything outside this device is kept under the app's DID: "unknown" when anyone who'd know didn't answer. */
async function keptElsewhere(app: Pick<InstalledApp, "id" | "bundleId">): Promise<Elsewhere | undefined> {
  // Any of the reads below that fails or takes too long says nothing: the app stays.
  return Promise.race([askElsewhere(app).catch(() => "unknown" as const), new Promise<"unknown">((done) => setTimeout(done, ASK_MS, "unknown"))]);
}

/** Whether a file of the app here is on a host, names ones there, or is shared by link. */
const filesElsewhere = async (id: string): Promise<boolean> => (await liveFilesOf(id)).some((f) => f.kind === "cloud" || !!f.actor || !!f.actors || !!f.live);

async function askElsewhere(app: Pick<InstalledApp, "id" | "bundleId">): Promise<Elsewhere | undefined> {
  const did = app.bundleId;
  if (inCloud.has(did)) return "cloud";
  const yes = () => (inCloud.add(did), "cloud" as const);
  if (await filesElsewhere(app.id)) return yes();
  // The cloud keeps nothing for an app until it has a build of it, and says of any whether it has (signed out too).
  const res = await fetch(`/api/cloud/bundles/${encodeURIComponent(did)}/latest`, { credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(5_000) }).catch(() => undefined);
  if (res?.ok) return yes();
  if (res?.status !== 404 || ((await res.json().catch(() => null)) as { error?: unknown } | null)?.error !== "not-found") return "unknown";
  const hosts = await appsElsewhere();
  if (!hosts) return "unknown";
  if (hosts.has(did)) return "cloud";
  // What the person allowed it in their account: AI and its limit, notifications, connections.
  const account = await loadAccount();
  if (account.status === "signed-out") return undefined;
  if (account.status !== "signed-in") return "unknown";
  // Read again now: a grant may have been made on another device.
  const view = await (await import("./grant-outbox")).accountView(true);
  if (!view) return "unknown";
  const grants = [view.ai, view.github, view.atproto, view.notifications].map((answers) => answers.of(did));
  if (grants.some((p) => p && p !== "unread")) return "cloud";
  return grants.includes("unread") ? "unknown" : undefined;
}

/** Moves every app here that can move, tidies up after those that did, and counts them once a day. Never throws. */
export async function moveDeviceApps(): Promise<void> {
  if (!navigator.locks) return;
  for (const { id, bundleId, moving } of await listApps().catch(() => [] as AppSummary[])) {
    const switched = moving?.to === bundleId && onOldKey(moving.from) && !onOldKey(moving.to);
    if (!switched && (!onOldKey(bundleId) || (moving?.retryAt ?? 0) > Date.now())) continue;
    // What is kept outside this device is asked before the lock, which the app's opens wait on. Under it, what is on
    // this device is asked again at once, and the rest once more just before the switch (move), within ASK_MS.
    let cloud = false;
    if (!switched) {
      const asked = await getApp(id).catch(() => undefined);
      if (!asked || asked.remote) continue;
      let hold = await holdsBack(asked).catch(() => "unknown" as const);
      cloud = hold === "cloud";
      // One tab at a time, so an app gets one new key; its opens don't wait on this lock.
      if (cloud) {
        const known = await ownMoves();
        hold = await navigator.locks
          .request(`${moveLock(id)}:cloud`, { ifAvailable: true }, async (lock) => {
            const app = lock && (await getApp(id));
            return app?.bundleId === bundleId ? throughCloud(app, known) : "waiting";
          })
          .catch(() => "unknown" as const);
      }
      if (hold) {
        holds.set(id, hold);
        continue;
      }
      holds.delete(id);
      // In use in some window: at a later scan, before an open of it waits on the lock.
      if (!(await freeEverywhere(id))) continue;
    }
    await navigator.locks
      .request(moveLock(id), { ifAvailable: true }, async (lock) => {
        const app = lock && (await getApp(id));
        if (!app || removalOf(id)) return;
        // Switched, and stopped before what this device keeps by DID followed.
        if (app.moving?.to === app.bundleId) return settle(id, app.moving.from, app.bundleId);
        if (switched || app.bundleId !== bundleId || app.pendingBundle || app.bundleUrl || (!cloud && (await filesElsewhere(id)))) return;
        await move(app, cloud);
      })
      .catch(() => fileShellError("key-move", "An app's move to its new key couldn't finish; the next scan goes on with it"));
  }
  await retireKeys().catch(() => {});
  await countDaily().catch(() => {});
}

const bufferOf = (b: Uint8Array): ArrayBuffer => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;

/** How long past its hold a move another browser began, and never went through with, keeps this one from beginning its own. */
const GIVEN_UP_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Takes the move of an app the cloud keeps something for one step on there, and says why the app stays for now; undefined
 * once the cloud has committed it to the key this browser holds. `own`: the moves the cloud tells this person of.
 */
async function throughCloud(app: InstalledApp, own: DidMove[] | undefined): Promise<Hold | undefined> {
  const { id, bundleId: from } = app;
  if (!KEY_MOVES_ON) return "cloud";
  if (!own) return "unknown";
  if ((await loadAccount()).status !== "signed-in") return "cloud";
  const hosts = await appsElsewhere();
  if (!hosts) return "unknown";
  if (hosts.has(from)) return "cloud";
  const known = own.find((m) => m.from === from && m.state !== "cancelled");
  if (known?.state === "stopped") return "stopped";
  const begun = app.moving?.to;
  /** The move the cloud has is this browser's, and this browser can go through with it. */
  const ours = !!known && known.to === begun && (await hasKey(begun));
  if (known?.state === "committed" && !ours) {
    // Another browser of this person's went through with its own: this one follows it (did-moves.ts).
    if (begun) await updateApp(id, { moving: undefined }, { when: (a) => a.bundleId === from && a.moving?.to === begun });
    return "cloud";
  }
  // Another browser's, this person's or not: they are asked (components/KeyMoves.tsx), and nothing gives way or goes ahead
  // here. This browser's own whose new key is gone begins again.
  if (known && !ours && known.to !== begun && Date.now() < known.at + GIVEN_UP_MS) return "elsewhere";
  if (app.pendingBundle || app.bundleUrl) return "busy";
  if (known?.state === "committed") return undefined;
  const { to, op } = await begin(app, ours ? undefined : known?.op?.at);
  if (!(await sendBuild(app, to))) return "cloud";
  if (ours && Date.now() < known.at) return "waiting";
  const signer = ours ? await getSigner(to) : undefined;
  const move = await bringMove(op, signer && (await signMoveConfirm(op, signer.sign)));
  // Committed just now: devices go on once every part of the cloud knows (did-moves.ts SETTLE_MS).
  if (move.state === "pending" || move.state === "committed") return "waiting";
  const now = (await getApp(id))?.moving;
  if (now?.to === to) await updateApp(id, { moving: { ...now, error: "The Alto cloud didn't take the move.", retryAt: Date.now() + RETRY_MS } }, { notify: true, when: (a) => a.bundleId === from });
  return "cloud";
}

/** Sees that the cloud has the build here signed as `to`: the same build, so a file that runs it takes both. False when the cloud has none of the app. */
async function sendBuild(app: InstalledApp, to: string): Promise<boolean> {
  const { id, bundleId: from } = app;
  const hash = app.hash ?? (await sha256Hex(app.bundle));
  if ((await getApp(id))?.moving?.sent === hash) return true;
  if (!(await latestCloudBundleOrThrow(from))) return false;
  await ensureUploaded(to, bufferOf(await signSameBuild(namedBundle(new Uint8Array(app.bundle), to), to)));
  const now = (await getApp(id))?.moving;
  if (now?.to !== to) throw new Error("The app was removed or changed meanwhile.");
  await updateApp(id, { moving: { ...now, sent: hash } }, { when: (a) => a.bundleId === from && a.moving?.to === to });
  return true;
}

/** The move this app is on, begun now unless it was before: its new key and the op, kept in one write. `after`: the op is signed anew if it isn't newer. */
async function begin(app: InstalledApp, after = 0): Promise<{ from: string; to: string; op: MoveOp }> {
  const { id, moving, bundleId: from } = app;
  const old = await getSigner(from);
  if (moving?.from === from && moving.op && (await hasKey(moving.to))) {
    const { to } = moving;
    if (moving.op.at > after) return { from, to, op: moving.op };
    const signer = await getSigner(to);
    if (!old || !signer) throw new Error("Its key isn't here.");
    const op = await signMoveOp(from, to, old.sign, signer.sign);
    await updateApp(id, { moving: { ...moving, op } }, { when: (a) => a.bundleId === from && a.moving?.to === to });
    return { from, to, op };
  }
  if (!old) throw new Error("Its key isn't here.");
  const key = await newSigningKey();
  const op = await signMoveOp(from, key.did, old.sign, signerOf(key).sign);
  const tx = await transaction([APPS, KEYS], "readwrite");
  const kept = done(tx);
  const now = (await req(tx.objectStore(APPS).get(app.id))) as InstalledApp | undefined;
  if (now?.bundleId === from) {
    tx.objectStore(KEYS).put(key);
    tx.objectStore(APPS).put({ ...now, moving: { from, to: key.did, op } } satisfies InstalledApp);
  }
  await kept;
  if (now?.bundleId !== from) throw new Error("The app was removed or changed meanwhile.");
  return { from, to: key.did, op };
}

/** Steps 1 to 5 at the top, for an app nothing holds back; `cloud`: its move is through there. A failure is kept on the app's record. */
async function move(stored: InstalledApp, cloud: boolean): Promise<void> {
  const { id, bundleId: from } = stored;
  /** Where the new copy is, once there may be one: erased if the app doesn't switch to it. */
  let made: { url: string; key?: string; to: string } | undefined;
  /** Whether the next scan tries again, not the next day's: nothing is wrong with the app or its copy. */
  let soon = false;
  try {
    // One the cloud committed is to that very key, or this browser would take the app to a DID the cloud knows nothing of.
    if (cloud && !(stored.moving && (await hasKey(stored.moving.to)))) throw new Error("Its new key isn't here.");
    const { to, op } = await begin(stored);
    const old = await bootTarget(stored);
    if (await onLegacyLabel(old.app)) throw new Error("Its data is still being brought over from before.");
    const app = await getApp(id);
    if (app?.bundleId !== from) return;
    const over = app.hash ?? (await sha256Hex(app.bundle));
    if (!app.hash) await updateApp(id, { hash: over }, { when: (a) => !a.hash && a.bundleId === from });
    // From the cloud, once it has the build here, so everyone's is the same one.
    if (cloud) await sendBuild(app, to);
    const signed = cloud ? await cloudBuild(to) : await signBuild(namedBundle(new Uint8Array(app.bundle), to), to);
    const verified = await verifySigned(signed);
    if (verified.identity.id !== to) throw new Error("The cloud's build of it is another app's.");
    const bundle = bufferOf(signed);
    const next = await bootTarget({ ...app, bundleId: to, ...(await newPlacement({ bundleId: to, remote: undefined })) });
    const key = next.key ? { key: next.key } : {};
    made = { url: `${next.origin}${ERASE_PATH}`, ...key, to };
    const copy = bundle.slice(0);
    const staged = await hiddenBootFrame(next.url, (post) => post({ type: "alto:stage", bundle: copy, apply: true, trust: {}, ...key }, [copy]), ["alto:staged"], { timeoutMs: 90_000 }).done;
    await carryOver(id, next.url, { type: "alto:carry", to, from, op, ...key, ...(old.key ? { fromKey: old.key } : {}) });
    // It opens as itself, from what its origin stores: the frame goes as it says so, before the app's page would load.
    const opened = await hiddenBootFrame(
      next.url,
      (post) => post({ type: "alto:open", hash: staged.hash, bundleHash: staged.bundleHash, trust: staged.trust, ...key }),
      ["alto:loaded", "alto:need-bundle"],
      { timeoutMs: 30_000 },
    ).done;
    if (opened.type !== "alto:loaded" || opened.bundleHash !== staged.bundleHash) throw new Error("Its new copy didn't open.");
    // Asked again: a file of it may have gone to a host meanwhile.
    const late = cloud ? undefined : await keptElsewhere(app);
    if (late) {
      soon = true;
      throw new Error(LATE[late]);
    }
    await replaceBundle(id, bundle, undefined, { staged: verified, over });
    await settle(id, from, to);
  } catch (error) {
    const now = await getApp(id).catch(() => undefined);
    // Switched: the next scan settles it. Never erase the copy it runs on.
    if (now && now.bundleId !== from) return;
    if (made) {
      const { url, key, to } = made;
      await hiddenBootFrame(url, (post) => post({ type: "alto:erase", id: to, ...(key ? { key } : {}) }), ["alto:erased"], { timeoutMs: 60_000 }).done.catch(() => {});
    }
    const moving = now?.moving;
    if (!moving) return;
    if ((error as { code?: unknown } | null)?.code === "carry-busy") soon = true;
    await updateApp(
      id,
      { moving: { ...moving, error: error instanceof Error ? error.message : String(error), retryAt: soon ? 0 : Date.now() + RETRY_MS } },
      { notify: true, when: (a) => a.bundleId === from },
    ).catch(() => {});
  }
}

/** The rest, once the record names `to`: a dev app it was promoted from signs with the new key, then did-moves.ts finish. */
async function settle(id: string, from: string, to: string): Promise<void> {
  await moveReleaseKey(from, to);
  await finish(id, from, to);
}

/** Deletes the old key of each app that moved and has opened since as its new DID (`sandbox`, which its boot page told). */
async function retireKeys(): Promise<void> {
  for (const app of await listApps()) {
    if (app.moving || onOldKey(app.bundleId) || app.sandbox?.identity?.id !== app.bundleId) continue;
    for (const did of movedFromOf(app)) {
      if (onOldKey(did) && (await hasKey(did)) && !(await listDevApps()).some((d) => d.releaseKey === did || d.signingKey === did)) await deleteKey(did);
    }
  }
}

const COUNTED_KEY = "old-key-apps-counted";

/**
 * Once a day per browser that has or had such apps, how many: counts alone, never which (error-filing.ts). They say
 * when Ed25519 bundles can stop running.
 */
async function countDaily(): Promise<void> {
  const apps = await listApps();
  const old = apps.filter((a) => onOldKey(a.bundleId));
  const moved = apps.filter((a) => !onOldKey(a.bundleId) && parseDid(a.bundleId)?.method === "key" && movedFromOf(a).some(onOldKey));
  if (!old.length && !moved.length) return;
  const tx = await transaction(META, "readwrite");
  const meta = tx.objectStore(META);
  const last = await req(meta.get(COUNTED_KEY));
  if (last !== utcDay()) meta.put(utcDay(), COUNTED_KEY);
  await done(tx);
  if (last === utcDay()) return;
  const held = (why: Hold) => old.filter((a) => holds.get(a.id) === why).length;
  fileShellCount("old-key-apps/installed", old.length);
  fileShellCount("old-key-apps/moved", moved.length);
  fileShellCount("old-key-apps/no-key", held("no-key"));
  fileShellCount("old-key-apps/cloud", (["cloud", "waiting", "elsewhere", "stopped"] as const).reduce((n, why) => n + held(why), 0));
  fileShellCount("old-key-apps/failed", old.filter((a) => a.moving?.retryAt && !holds.has(a.id)).length);
}
