// Where an installed app runs. An app used to run on its id's own origin, labelForId(its DID), the same in every appOS
// and every site, so the origin named the app to anyone who saw it; then (AUI-844 step 6) on labelSalted(its id, salt).
// Now (AUI-856) every page that frames an app gets its own copy, bound to that page's origin, and appOS is one such
// page: an app it installs runs on labelInSalted(its id, appOS's origin, this install's salt). The same app gets
// another origin on each install, and only this appOS can tell which app an origin is.
//
// The salt goes to the sandbox only in the boot page's fragment (src/lib/fragment.ts), which the boot page reads and
// removes before anything else runs there; an app never sees it. It is kept in this appOS's IndexedDB ("meta"), and a
// copy on the keep origin (KEEP_LABEL), so an appOS that loses its own storage but not its apps' finds its apps' data
// again. Salt secrecy is privacy only: what keeps an app from another's data is the boot page's parent check.
//
// An app installed before stays on the origin it ran on (its own, or labelSalted) until the cut: nothing moves, and at
// the cut it starts fresh on its new origin.
//
// Not salted: apps from a URL, on labelIn(their URL, appOS's origin): the sandbox's server proxies their files and
// checks that origin, and has no salt.
import { setOriginMove, type InstalledApp } from "./apps";
import { OLD_LABELS_OPEN } from "../../../sandbox/src/config";
import { COPY_LABEL_CHARS } from "./swbn/identity";
import { db, META, req } from "./db";
import { SALT_RE, toBase64url, writeFragment } from "./fragment";
import { labelIn, labelInSalted } from "./swbn/identity";
import { SANDBOX_FLAGS, sandboxOrigin } from "./sandbox";

const SALT_KEY = "origin-salt";
/** Set once the keep origin holds this salt, so it isn't framed again on every start. */
const KEPT_KEY = "origin-salt-kept";
/** The sandbox origin that keeps a copy of the salt (workers/sandbox/src/config.ts). */
export const KEEP_LABEL = "appos-keep";
const FRAME_TIMEOUT_MS = 15_000;

/** What became of an app's move to its salted origin. */
export type OriginMove =
  | { to: string; state: "copying"; at: number; tries: number }
  | { to: string; state: "moved"; from: string; at: number; items: number }
  | { to: string; state: "failed"; reason: string; at: number; tries: number };

/**
 * Where a newly installed app runs: on its origin for this appOS (labelInSalted, with this install's salt, which the
 * first install makes), or for an app that doesn't salt, labelIn(its id, this origin). Never its id's own.
 */
export async function newPlacement(app: Pick<InstalledApp, "key" | "remote" | "bundleId">): Promise<Pick<InstalledApp, "runsOn" | "originMove">> {
  const to = salts(app) ? await labelInSalted(app.bundleId, location.origin, await getSalt()) : await labelIn(app.bundleId, location.origin);
  return { runsOn: to, originMove: { to, state: "moved", from: app.key, at: Date.now(), items: 0 } };
}

/**
 * Whether `app` still runs on a label from before AUI-856: its id's own, or labelSalted. Those open only until the cut.
 */
export function onOldLabel(app: Pick<InstalledApp, "key" | "runsOn">): boolean {
  return runsOn(app).length !== COPY_LABEL_CHARS;
}

/** What placing an app reads and writes. */
type Placeable = Pick<InstalledApp, "id" | "key" | "runsOn" | "remote" | "bundleId">;

/**
 * `app`, placed. Until the cut, as it is. After it (OLD_LABELS_OPEN off, the same flag that stops the sandbox opening
 * old labels, so both change in one deploy), an app still on an old label is placed on its new origin and starts fresh
 * there. Nothing moves; its old origin's data is left behind. Only bootTarget calls it.
 */
async function placeApp<T extends Placeable>(app: T): Promise<T> {
  if (OLD_LABELS_OPEN || !onOldLabel(app)) return app;
  const placed = await newPlacement(app);
  if (!placed.runsOn || !placed.originMove) return app;
  await setOriginMove(app.id, placed.originMove, placed.runsOn);
  return { ...app, ...placed, sandbox: undefined };
}

/** The label of the origin `app` runs on: its salted one once it moved there, else its id's own. */
export function runsOn(app: Pick<InstalledApp, "key" | "runsOn">): string {
  return app.runsOn ?? app.key;
}

/** Whether `app` runs on a salted origin when placed: an installed app with a signed id, not a URL app or a dev preview. */
export function salts(app: Pick<InstalledApp, "remote" | "bundleId">): boolean {
  return !app.remote && app.bundleId.startsWith("did:");
}

// --- The salt

let salt: Promise<string> | undefined;

/** This install's salt: kept, else recalled from the keep origin, else made (and kept there). */
export function getSalt(): Promise<string> {
  salt ??= (async () => {
    const stored = await storedSalt();
    if (stored) {
      if (!(await req((await db()).transaction(META).objectStore(META).get(KEPT_KEY)))) void keepSalt(stored).then(() => markKept(), () => {});
      return stored;
    }
    // appOS's storage was cleared, or this is a new install: the keep origin may still hold the salt its apps use.
    const fresh = toBase64url(crypto.getRandomValues(new Uint8Array(32)));
    const kept = await keepSalt(fresh).catch(() => undefined);
    const chosen = kept && SALT_RE.test(kept) ? kept : fresh;
    const tx = (await db()).transaction(META, "readwrite");
    tx.objectStore(META).put(chosen, SALT_KEY);
    if (kept === chosen) tx.objectStore(META).put(true, KEPT_KEY);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return chosen;
  })().catch((error) => {
    salt = undefined;
    throw error;
  });
  return salt;
}

/** The salt this appOS's IndexedDB holds, if any. */
async function storedSalt(): Promise<string | undefined> {
  const stored = (await req((await db()).transaction(META).objectStore(META).get(SALT_KEY))) as unknown;
  return typeof stored === "string" && SALT_RE.test(stored) ? stored : undefined;
}

async function markKept() {
  const tx = (await db()).transaction(META, "readwrite");
  tx.objectStore(META).put(true, KEPT_KEY);
}

/** Gives the keep origin `value` unless it holds one already; resolves to the one it holds. */
async function keepSalt(value: string): Promise<string | undefined> {
  const answer = await bootFrame(KEEP_LABEL, undefined, (post) => post({ type: "appos:keep-salt", salt: value }), ["appos:salt"]);
  return (answer as { salt?: string }).salt;
}

// --- Hidden boot pages

/**
 * Opens `label`'s boot page in a hidden frame (with `salt` in its fragment), sends what `start` posts once it is
 * ready, and resolves with the first message whose type is in `until` (an appos:error rejects).
 */
export function bootFrame(
  label: string,
  salt: string | undefined,
  start: (post: (msg: unknown, transfer?: Transferable[]) => void) => void,
  until: string[],
  timeoutMs = FRAME_TIMEOUT_MS,
): Promise<Record<string, unknown>> {
  const origin = sandboxOrigin(label);
  return new Promise<Record<string, unknown>>((resolve, reject) => {
    const iframe = document.createElement("iframe");
    iframe.referrerPolicy = "no-referrer";
    iframe.setAttribute("sandbox", SANDBOX_FLAGS);
    iframe.setAttribute("aria-hidden", "true");
    iframe.tabIndex = -1;
    iframe.style.cssText = "position:fixed;width:0;height:0;border:0;visibility:hidden";
    const timer = setTimeout(() => finish(new Error(`The sandbox did not answer within ${Math.round(timeoutMs / 1000)} s.`)), timeoutMs);
    const finish = (error?: Error, value?: Record<string, unknown>) => {
      clearTimeout(timer);
      window.removeEventListener("message", onMessage);
      iframe.remove();
      if (error) reject(error);
      else resolve(value!);
    };
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== origin || event.source !== iframe.contentWindow) return;
      const data = event.data as { type?: string; message?: string; code?: string } | null;
      if (data?.type === "appos:ready") start((msg, transfer = []) => iframe.contentWindow?.postMessage(msg, origin, transfer));
      else if (data?.type && until.includes(data.type)) finish(undefined, data as Record<string, unknown>);
      else if (data?.type === "appos:error") finish(Object.assign(new Error(data.message ?? "The sandbox refused."), { code: data.code }));
    };
    window.addEventListener("message", onMessage);
    iframe.src = `${origin}/__appos/boot.html${salt ? writeFragment({ s: salt }) : ""}`;
    document.body.append(iframe);
  });
}

/**
 * Where `app` boots, the one way there: placed first (placeApp), then its origin and its boot page's address, with the
 * salt in its fragment when it runs on a salted origin. Every boot of an installed app goes through here: opening it
 * (sandbox.ts launch), staging an update (updates.ts stage) and erasing its origin (sandbox.ts eraseOrigin), so an app
 * not opened since the cut boots on its new origin whichever comes first.
 */
export async function bootTarget<T extends Placeable>(app: T): Promise<{ app: T; origin: string; url: string }> {
  const placed = await placeApp(app);
  const origin = sandboxOrigin(runsOn(placed));
  const salt = placed.runsOn && salts(placed) ? writeFragment({ s: await getSalt() }) : "";
  return { app: placed, origin, url: `${origin}/__appos/boot.html${salt}` };
}
