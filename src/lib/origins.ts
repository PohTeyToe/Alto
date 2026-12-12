// Where an installed app runs (AUI-844 step 6). An app used to run on its id's own origin, labelForId(its DID), the
// same in every appOS and every site, so the origin named the app to anyone who saw it (an app it hosts sees its
// ancestors' origins). Now each appOS install keeps a random salt, and an app runs on labelSalted(its id, salt): the
// same app gets another origin on each install, and only this appOS can tell which app an origin is.
//
// The salt goes to the sandbox only in the boot page's fragment (src/lib/fragment.ts), which the boot page reads and
// removes before anything else runs there; an app never sees it. It is kept in this appOS's IndexedDB ("meta"), and a
// copy on the keep origin (KEEP_LABEL), so an appOS that loses its own storage but not its apps' finds its apps' data
// again. Salt secrecy is privacy only: what keeps an app from another's data is the boot page's parent check.
//
// An app installed before that and not moved since stays on its own origin until the cut (AUI-856): nothing moves.
//
// Not salted, for now: apps from a URL (the sandbox's server checks their origin is their URL's hash), dev previews,
// and every embed in a site (@assistant-ui/appos-host): a site's copy of an app is its own already.
import { type InstalledApp } from "./apps";
import { db, META, req } from "./db";
import { SALT_RE, toBase64url, writeFragment } from "./fragment";
import { labelSalted } from "./swbn/identity";
import { SANDBOX_FLAGS, sandboxOrigin } from "./sandbox";

const SALT_KEY = "origin-salt";
/** Set once the keep origin holds this salt, so it isn't framed again on every start. */
const KEPT_KEY = "origin-salt-kept";
/** The sandbox origin that keeps a copy of the salt (sandbox/src/config.ts). */
export const KEEP_LABEL = "appos-keep";
const FRAME_TIMEOUT_MS = 15_000;

/** What became of an app's move to its salted origin. */
export type OriginMove =
  | { to: string; state: "copying"; at: number; tries: number }
  | { to: string; state: "moved"; from: string; at: number; items: number }
  | { to: string; state: "failed"; reason: string; at: number; tries: number };

/**
 * Where a newly installed app runs: straight on its salted origin. It never ran on its id's own (removing an app erases
 * that origin), so nothing moves and its first open frames nothing more. Nothing, for an app that doesn't salt, or
 * before this appOS has its salt: an install never waits on the keep origin's frame, so the first app installed moves
 * on its first open (an empty copy), as an app installed before.
 */
export async function newPlacement(app: Pick<InstalledApp, "key" | "remote" | "bundleId">): Promise<Pick<InstalledApp, "runsOn" | "originMove">> {
  if (!salts(app)) return {};
  try {
    const salt = await storedSalt();
    if (!salt) return {};
    const to = await labelSalted(app.bundleId, salt);
    return { runsOn: to, originMove: { to, state: "moved", from: app.key, at: Date.now(), items: 0 } };
  } catch {
    return {};
  }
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

/** The boot page's address for `app` (placed): with the salt in its fragment when the app runs on its salted origin. */
export async function bootUrl(app: Pick<InstalledApp, "key" | "runsOn">): Promise<string> {
  const base = `${sandboxOrigin(runsOn(app))}/__appos/boot.html`;
  return app.runsOn ? base + writeFragment({ s: await getSalt() }) : base;
}
