// One document = one Alto live file. A file on a host keeps its Markdown in its LiveWorker (backend/index.ts); a file on
// this device (signed out) keeps it as one record in this origin's IndexedDB, keyed by the live file's id, since every
// file of the app shares the origin. That storage is only a cache (Safari wipes it at every quit): a file here moves to
// the person's host as soon as one takes it, and its record moves into the file (main.tsx moveOf).
import { alto, CloudError, type LiveFile } from "@alto-os/sdk";
import { Leaving } from "alto-ui/leaving";

const DB = "markdown";
const STORE = "docs";

export interface DocRecord {
  id: string;
  text: string;
  /**
   * A document on a link of its own, with something in `text` that its cloud may not have: the cloud's text it was typed
   * over, and the one that was on its way there, if any (main.tsx).
   */
  unsent?: { over: string; sent?: string };
  /** When it was written (alto-ui/leaving). */
  at?: number;
}

/** What a page leaves of its document as it goes. */
const leftBehind = new Leaving<DocRecord>("markdown:parting:", (d) => d.text);

let dbPromise: Promise<IDBDatabase> | undefined;
/** The database once open, so a write can start in the same task (a closing frame runs no later one). */
let opened: IDBDatabase | undefined;
function db() {
  dbPromise ??= new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE, { keyPath: "id" });
    open.onsuccess = () => resolve((opened = open.result));
    open.onerror = () => reject(open.error);
  });
  return dbPromise;
}

/** Settles once the transaction has committed (or failed): a write that succeeded but didn't commit isn't saved. */
function run<T>(d: IDBDatabase, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = d.transaction(STORE, mode);
    const r = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(r?.result as T);
    t.onabort = () => reject(t.error ?? new DOMException("The save was aborted.", "AbortError"));
    // Commit now, not when the task ends: the frame may be gone by then (a tab closed right after an edit).
    if (r) t.commit?.();
  });
}

function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  return opened ? run(opened, mode, fn) : db().then((d) => run(d, mode, fn));
}

export const loadDoc = (id: string) => leftBehind.load(id, (change) => tx<void>("readwrite", change));

/** Deletes the record this device kept for file `id` (it moved into the file's LiveWorker), if it still says `text`; whether it did. */
export async function deleteDoc(id: string, text: string): Promise<boolean> {
  let same = true;
  await tx<void>("readwrite", (s) => {
    const r = s.get(id);
    r.onsuccess = () => {
      // As loadDoc answers it: it may not have had the room to write the copy in.
      const now = leftBehind.now(id, r.result as DocRecord | undefined);
      same = !now || now.text === text;
      if (same) s.delete(id);
    };
  });
  if (same) leftBehind.clear(id);
  return same;
}

/** `leaving`: the page is going. */
export async function saveDoc(id: string, text: string, unsent?: DocRecord["unsent"], leaving = false) {
  const rec = leftBehind.timed({ id, text, ...(unsent && { unsent }) });
  if (leaving) leftBehind.leave(rec);
  const there = leftBehind.there(id);
  await tx("readwrite", (s) => s.put(rec));
  leftBehind.saved(id, there);
  // Another tab of this app may be showing the file (or waiting to be filled).
  channel.postMessage({ type: "saved", id });
}

/** Tells this origin's other tabs when a document was saved. */
export const channel = new BroadcastChannel("markdown");

/** Deletes the documents the user deleted in Alto. */
alto.onLiveFileRemoved(async (ids) => {
  for (const id of ids) {
    leftBehind.clear(id);
    await tx("readwrite", (s) => s.delete(id)).catch(() => {});
  }
});

/** This frame's file: its live file in Alto, or "dev" outside Alto (vite dev). */
export async function currentFile(): Promise<Pick<LiveFile, "id"> & Partial<Pick<LiveFile, "kind" | "actor">>> {
  const of = (file: LiveFile | undefined) => ({ id: file?.id ?? "primary", ...(file && { kind: file.kind }), ...(file?.actor && { actor: file.actor }) });
  try {
    return of(await alto.liveFile());
  } catch (e) {
    if (e instanceof CloudError && e.code === "no-shell") return { id: "dev" };
    // A lookup that failed inside Alto is asked again; another failure shows, never another file's document.
    return of(await alto.liveFile());
  }
}
