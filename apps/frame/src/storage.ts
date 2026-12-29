// One design = one Alto live file. A local file's document is one JSON record in this origin's IndexedDB, keyed by the
// live file's id; every file of the app shares the origin, so the id keeps them apart (as Markdown's store does). A
// cloud file's document is its LiveWorker's (SharedFile.tsx), and only its viewport is kept here, beside it.
import { alto, CloudError, type LiveFile } from "@alto-os/sdk";

const DB = "frame";
const STORE = "docs";

interface DocRecord {
  id: string;
  json: string;
  /** When it was written. None: by a build from before it said so. */
  at?: number;
}

/** Where the page reads and writes its document. */
export interface Storage {
  load(): Promise<string | undefined>;
  /**
   * Refused (Gone) once the document this page had here is gone: it moved into its file, or was deleted, and written again
   * it would be offered to the account once more. `leaving`: the page is going, and has no time to look.
   */
  save(json: string, leaving?: boolean): Promise<void>;
  /** Sets only these fields of the saved JSON, leaving the rest as it is there (another tab's edits). Nothing when there is none: it moved into its file, or was deleted. */
  patch?(fields: Record<string, unknown>): Promise<void>;
}

/** Why a save was refused: what was kept here isn't any more. */
export class Gone extends Error {}

/** Says to this origin's other tabs that a design left this browser, so one that is closed knows it at once. */
const left = new BroadcastChannel("frame-left");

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

/**
 * What a page wrote as it went. localStorage writes at once: Safari's engine drops a write to IndexedDB that hasn't ended
 * by then. It goes in as the design is opened next (load). No room for a large one: then there is IndexedDB alone.
 */
const parting = {
  key: (id: string) => `frame:parting:${id}`,
  get(id: string): { json: string; at: number } | undefined {
    try {
      return JSON.parse(localStorage.getItem(this.key(id)) ?? "null") ?? undefined;
    } catch {
      return undefined;
    }
  },
  raw(id: string): string | null {
    try {
      return localStorage.getItem(this.key(id));
    } catch {
      return null;
    }
  },
  /** Takes away the copy `there`, unless another page has left one since. */
  drop(id: string, there: string | null) {
    if (there !== null && this.raw(id) === there) this.put(id, undefined);
  },
  put(id: string, json: string | undefined, at = 0) {
    try {
      localStorage.removeItem(this.key(id));
      if (json !== undefined && json.length <= MOST) localStorage.setItem(this.key(id), JSON.stringify({ json, at }));
    } catch {
      /* no storage, or full */
    }
  },
};

/** The copy a page left, where it is newer than the record. Every record gets a time (load), so one without was written since, by an older build. */
const newerOf = (last: ReturnType<typeof parting.get>, rec: DocRecord | undefined) => (last && (!rec || (rec.at !== undefined && last.at > rec.at)) ? last : undefined);

/** The largest copy, in characters: localStorage holds 5 million for all of Frame. */
const MOST = 2_000_000;

/** The document of live file `id`, in this origin's IndexedDB. */
export function fileStorage(id: string): Storage {
  /** Whether this page had it here, and that it is gone since: for good, whatever is kept under its id later. */
  let seen = false;
  let gone = false;
  /** The time of the record this page read or wrote last: a clock set back doesn't make the next one older. */
  let known = 0;
  const next = () => (known = Math.max(Date.now(), known + 1));
  left.addEventListener("message", ({ data }) => (gone ||= seen && data === id));
  return {
    async load() {
      const there = parting.raw(id);
      const last = parting.get(id);
      let json: string | undefined;
      await tx<void>("readwrite", (s) => {
        const r = s.get(id);
        r.onsuccess = () => {
          const rec = r.result as DocRecord | undefined;
          const newer = newerOf(last, rec);
          json = newer?.json ?? rec?.json;
          if (json !== undefined && (newer || rec?.at === undefined)) s.put({ id, json, at: newer?.at ?? Date.now() } satisfies DocRecord);
          known = Math.max(known, newer?.at ?? rec?.at ?? 0);
        };
      }).then(
        () => parting.drop(id, there),
        // No room to write it in: it opens all the same, and what was left stays for the next time.
        (e: unknown) => {
          if (json === undefined) throw e;
        },
      );
      seen ||= json !== undefined;
      return json;
    },
    async save(json, leaving) {
      const at = next();
      const put = (s: IDBObjectStore) => s.put({ id, json, at } satisfies DocRecord);
      if (!gone && leaving) parting.put(id, json, at);
      const there = parting.raw(id);
      if (!gone && (leaving || !seen)) await tx("readwrite", put);
      else if (!gone)
        await tx<void>("readwrite", (s) => {
          const r = s.getKey(id);
          r.onsuccess = () => (r.result === undefined ? (gone = true) : put(s));
        });
      if (gone) throw new Gone("This design isn't in this browser any more.");
      seen = true;
      parting.drop(id, there);
    },
    patch: (fields) =>
      tx<void>("readwrite", (s) => {
        const r = s.get(id);
        r.onsuccess = () => {
          const rec = r.result as DocRecord | undefined;
          let doc: Record<string, unknown>;
          try {
            if (!rec) return;
            doc = JSON.parse(rec.json) as Record<string, unknown>;
          } catch {
            /* unreadable: left as it is */
            return;
          }
          s.put({ ...rec, json: JSON.stringify({ ...doc, ...fields }) } satisfies DocRecord);
        };
      }),
  };
}

/** Deletes the document this device kept for file `id` (it moved into the file's LiveWorker), if it is still `json`; whether it was. */
export async function forgetDesign(id: string, json: string): Promise<boolean> {
  let same = true;
  const last = parting.get(id);
  await tx<void>("readwrite", (s) => {
    const r = s.get(id);
    r.onsuccess = () => {
      const rec = r.result as DocRecord | undefined;
      // As load answers it: it may not have had the room to write the copy in.
      const now = newerOf(last, rec) ?? rec;
      same = !now || now.json === json;
      if (same) s.delete(id);
    };
  });
  if (same) {
    parting.put(id, undefined);
    left.postMessage(id);
  }
  return same;
}

/** Keeps a copy of a document the page couldn't read, beside the file's own record, so starting fresh loses nothing. */
export const keepUnreadable = (id: string, json: string) => fileStorage(`${id}:unreadable:${Date.now()}`).save(json);

/** Deletes the designs the person deleted in Alto, with the unreadable copies kept beside them. */
alto.onLiveFileRemoved(async (ids) => {
  for (const id of ids) {
    // A cloud file's viewport too (main.tsx).
    for (const key of [id, `${id}:viewport`]) parting.put(key, undefined);
    await tx("readwrite", (s) => s.delete(id)).catch(() => {});
    await tx("readwrite", (s) => s.delete(IDBKeyRange.bound(`${id}:`, `${id}:\uffff`))).catch(() => {});
  }
});

/**
 * This frame's file: its live file id in Alto ("dev" outside Alto, in vite dev), and for a cloud file its
 * LiveWorker, which holds the design instead of this origin's IndexedDB.
 */
export async function currentFile(): Promise<{ id: string; actor?: string; local?: true }> {
  const of = (file: LiveFile | undefined) => ({ id: file?.id ?? "primary", ...(file?.actor && { actor: file.actor }), ...(file?.kind === "local" && { local: true as const }) });
  try {
    return of(await alto.liveFile());
  } catch (e) {
    if (e instanceof CloudError && e.code === "no-shell") return { id: "dev" };
    // A lookup that failed inside Alto is asked again; another failure shows, never another file's design.
    return of(await alto.liveFile());
  }
}
