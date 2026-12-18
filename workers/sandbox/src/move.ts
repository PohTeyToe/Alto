// A copy's data, from its old origin to its new one (AUI-941). Until then a page's copy of an app ran on the first 26
// base32 characters of its label's hash (identity.ts); now it runs on all 52, so every copy has a new origin, and what
// the app kept on the old one is out of its reach there. This moves it, once, before the app's first page on the new
// origin:
//
//   new origin's boot page (boot.ts)        frames MOVE_PATH on the old origin (config.ts movedFrom: the label's first 26)
//   old origin (move-page.ts)   -> parent   appos:move-ready
//   new                         -> old      appos:move-out, or appos:move-drop when the new copy is being erased
//   old                         -> new      appos:move-out { data? } (data once: none after it moved), appos:move-dropped,
//                                           appos:move-refused (not that origin's app), appos:move-failed (try again)
//   new                         -> old      appos:move-done, once the data is stored; old -> new appos:move-noted
//
// Both ends check the other by the origin the browser reports. The old origin answers only the origin its own records
// say its app runs on now: the whole label of the app and parent (labelIn) or chain (labelInChain) it was bound to,
// which must also start with its own label, so records the app wrote there can't send its data anywhere else. The new
// origin takes data only from its frame on the old origin, which only the sandbox's page answers.
//
// What moves: the app's IndexedDB databases (not the sandbox's own records: the new copy is checked as on a first
// install), localStorage and its origin private file system. A record moves only where its key is free and an item only
// where it is unset, so what the app already wrote on the new origin wins. Not Cache Storage (the sandbox's copies of the
// app's files, and caches), cookies, sessionStorage, the service worker or the companion origin's storage (the
// extension host's, which it rebuilds). The old origin keeps its data, marked moved, so it is handed over once; erasing
// the new copy (appos:erase) erases the old one too. While a move is due (store.ts moveDue: never tried,
// or failed long enough ago: 1 minute, x4 each time, then daily), the service worker turns down the parent's quick opens (sw.ts
// quickOpen), so the open goes through the boot page, which tries it. A boot that fails records it, so the app it then
// opens (by that same quick open) and the next opens run as they are until the next try is due.
//
// Remove after Mar 15, 2027, with MOVE_PATH: a copy not opened by then starts fresh.
import { labelIn, labelInChain } from "../../dashboard/src/lib/swbn/identity";
import { MOVE_PATH, movedFrom, originLabel } from "./config";
import { moveDue, openStore, readMoved, readOriginMeta, writeMoved, writeMoveFailed } from "./store";
import { eraseOrigin } from "./erase";
import { packOrigin, sandboxStore, unpackOrigin, type OriginData } from "./origin-data";

// --- The old origin's side

/**
 * Whether `asker` (as the browser reported it) is where this origin's app runs now: its label the whole one of the app
 * and parent, or chain, this origin's records name, and this origin that label's first 26 characters (movedFrom).
 */
async function movesTo(db: IDBDatabase, asker: string): Promise<boolean> {
  if (movedFrom(asker) !== location.origin) return false;
  const meta = await readOriginMeta(db);
  const id = meta.bound ?? meta.range?.identity.id ?? meta.urlBundle?.url ?? meta.remote?.base;
  const label =
    meta.bound && meta.chain
      ? await labelInChain(meta.bound, meta.chain).catch(() => undefined)
      : id && meta.parent
        ? await labelIn(id, meta.parent).catch(() => undefined)
        : undefined;
  return !!label && originLabel(new URL(asker).hostname) === label;
}

/** MOVE_PATH's page (move-page.ts): answers the one origin that frames it. */
export function serveMove(): void {
  const label = originLabel(location.hostname);
  if (window.parent === window || !label || !/^[a-z2-7]{26}$/.test(label)) return;
  let asker: string | undefined;
  let busy = false;
  addEventListener("message", (e) => {
    if (e.source !== window.parent || busy || (asker && e.origin !== asker)) return;
    asker = e.origin;
    busy = true;
    void answer(e.origin, (e.data as { type?: unknown } | null)?.type).finally(() => (busy = false));
  });
  window.parent.postMessage({ type: "appos:move-ready" }, "*");
}

async function answer(asker: string, type: unknown): Promise<void> {
  const reply = (message: unknown) => window.parent.postMessage(message, asker);
  let db: IDBDatabase | undefined;
  try {
    db = await sandboxStore();
    if (!db || !(await movesTo(db, asker))) return reply({ type: "appos:move-refused" });
    if (type === "appos:move-drop") {
      db.close();
      db = undefined;
      await eraseOrigin();
      return reply({ type: "appos:move-dropped" });
    }
    if (type === "appos:move-done") {
      await writeMoved(db);
      return reply({ type: "appos:move-noted" });
    }
    if (type !== "appos:move-out") return;
    if (await readMoved(db)) return reply({ type: "appos:move-out" });
    reply({ type: "appos:move-out", data: await packOrigin() });
  } catch {
    reply({ type: "appos:move-failed" });
  } finally {
    db?.close();
  }
}

// --- The new origin's side


/** How long the old origin's page may take to load, and then to hand over everything, or to erase itself. */
const READY_MS = 10_000;
const DATA_MS = 120_000;
const DROP_MS = 15_000;
const NOTED_MS = 5_000;

/**
 * Asks this origin's old one (movedFrom) for its data, or with `drop`, to erase it. True when that is settled: the data
 * stored here, nothing to move, or the old origin erased; false to ask again on a later boot (offline, no answer, a
 * failure on either side). True at once for an origin that has no old one.
 */
export function fromOldOrigin(drop: boolean, onData?: () => void): Promise<boolean> {
  const old = movedFrom(location.origin);
  if (!old) return Promise.resolve(true);
  if (!navigator.onLine) return Promise.resolve(false);
  return new Promise((resolve) => {
    const frame = document.createElement("iframe");
    frame.hidden = true;
    let timer = setTimeout(() => finish(false), READY_MS);
    let finished = false;
    const finish = (settled: boolean) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      removeEventListener("message", onMessage);
      frame.remove();
      resolve(settled);
    };
    const post = (type: string) => frame.contentWindow?.postMessage({ type }, old);
    const onMessage = (e: MessageEvent) => {
      if (e.source !== frame.contentWindow || e.origin !== old) return;
      const d = e.data as { type?: unknown; data?: OriginData } | null;
      if (d?.type === "appos:move-ready") {
        clearTimeout(timer);
        // Erasing waits on this with the person watching (the parent gives the whole erase 60 s): an old origin that
        // doesn't say it's gone in time stays as it is, marked moved, so its data never comes over (erase-copy.ts).
        timer = setTimeout(() => finish(false), drop ? DROP_MS : DATA_MS);
        post(drop ? "appos:move-drop" : "appos:move-out");
      } else if (d?.type === "appos:move-out" && !drop) {
        if (!d.data) return finish(true);
        onData?.();
        unpackOrigin(d.data).then(
          () => {
            // The data is here: a lost appos:move-noted only means the old origin may offer it again, which adds nothing.
            post("appos:move-done");
            clearTimeout(timer);
            timer = setTimeout(() => finish(true), NOTED_MS);
          },
          () => finish(false),
        );
      } else if (d?.type === "appos:move-noted" || d?.type === "appos:move-dropped" || d?.type === "appos:move-refused") {
        finish(true);
      } else if (d?.type === "appos:move-failed") {
        finish(false);
      }
    };
    addEventListener("message", onMessage);
    frame.src = `${old}${MOVE_PATH}`;
    document.body.append(frame);
  });
}

/** How long a boot shows that the move failed before the app opens. */
const MOVE_NOTICE_MS = 3_000;

/**
 * Moves the old origin's data here, once: on the first boot that settles it (fromOldOrigin). A failure is recorded, and
 * a later boot tries again once it is due (store.ts moveDue: further apart each time, then daily); the app opens
 * either way, after a few seconds' notice that its data is still waiting. Offline it doesn't try, and nothing is counted.
 */
export async function moveIn(say: (text: string) => void): Promise<void> {
  if (!movedFrom(location.origin)) return;
  const db = await openStore();
  try {
    if (!navigator.onLine || !(await moveDue(db))) return;
    if (await fromOldOrigin(false, () => say("Bringing over this app's data…"))) await writeMoved(db);
    else if (navigator.onLine) {
      await writeMoveFailed(db);
      // The person's data is still on the old origin: say so, long enough to read, then the app opens as it is.
      say("This app's earlier data hasn't come over yet. Alto tries again when you open the app later.");
      await new Promise((r) => setTimeout(r, MOVE_NOTICE_MS));
    }
  } finally {
    db.close();
  }
}
