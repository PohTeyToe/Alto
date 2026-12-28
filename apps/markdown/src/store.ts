// One document = one Alto live file. A file on a host keeps its Markdown in its LiveWorker (backend/index.ts); a file on
// this device (signed out) keeps it as one record in this origin's IndexedDB, keyed by the live file's id, since every
// file of the app shares the origin. That storage is only a cache (Safari wipes it at every quit): a file here moves to
// the person's host as soon as one takes it, and its record moves into the file (main.tsx moveOf).
import { alto, CloudError, type LiveFile } from "@alto-os/sdk";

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
}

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
function run<T>(d: IDBDatabase, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = d.transaction(STORE, mode);
    const r = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(r.result);
    t.onabort = () => reject(t.error ?? new DOMException("The save was aborted.", "AbortError"));
    // Commit now, not when the task ends: the frame may be gone by then (a tab closed right after an edit).
    t.commit?.();
  });
}

function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return opened ? run(opened, mode, fn) : db().then((d) => run(d, mode, fn));
}

export const loadDoc = (id: string) => tx<DocRecord | undefined>("readonly", (s) => s.get(id));

/** Deletes the record this device kept for file `id` (it moved into the file's LiveWorker), if it still says `text`; whether it did. */
export async function deleteDoc(id: string, text: string): Promise<boolean> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction(STORE, "readwrite");
    const s = t.objectStore(STORE);
    let same = true;
    const now = s.get(id);
    now.onsuccess = () => {
      const rec = now.result as DocRecord | undefined;
      same = !rec || rec.text === text;
      if (same) s.delete(id);
    };
    t.oncomplete = () => resolve(same);
    t.onabort = () => reject(t.error ?? new DOMException("The delete was aborted.", "AbortError"));
  });
}

export async function saveDoc(id: string, text: string, unsent?: DocRecord["unsent"]) {
  await tx("readwrite", (s) => s.put({ id, text, ...(unsent && { unsent }) } satisfies DocRecord));
  // Another tab of this app may be showing the file (or waiting to be filled).
  channel.postMessage({ type: "saved", id });
}

/** Tells this origin's other tabs when a document was saved. */
export const channel = new BroadcastChannel("markdown");

/** Deletes the documents the user deleted in Alto. */
alto.onLiveFileRemoved(async (ids) => {
  for (const id of ids) await tx("readwrite", (s) => s.delete(id)).catch(() => {});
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
