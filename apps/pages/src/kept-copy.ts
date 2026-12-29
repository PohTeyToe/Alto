// A page's own copy of what its file last showed (IndexedDB, this app's origin), so that the page can be read while its
// file can't be reached: offline, its host away. It is shown as what it is, with when it is from, and nothing on it changes.
//
// Only where the shell says a copy of this file may be kept, and under what (its hello's `kept`, in no SDK type). This
// origin is Pages' for everybody who signs in on this browser, and without network it has no way to tell who is here; the
// shell has (it decides whose files open here at all), so the shell says it, file by file, with a key that is one
// person's and one file's. A copy is under that key and is read back by it alone: no file gets another's, nobody gets
// somebody else's, and a file the shell opens without that word gets none, whatever is still here. As the person signs out it goes: here while the page is open, else by Alto (COPIES,
// workers/sandbox/src/erase-page.ts).
import type { LiveFile } from "@alto-os/sdk";
import { COPIES } from "alto-ui/kept-names";
import { onPageAway } from "alto-ui/on-page-away";

const DB = `${COPIES}pages`;
const STORE = "pages";
/** How long after a change the copy is written: a page that is being typed on changes at every key. */
const WAIT_MS = 2000;

/** What is kept: `at`, when the file last said so (ms). */
export type Copy<T> = { at: number; value: T };

/** The key under which a copy of `file` may be kept and shown, as the shell says; undefined: none of this file. */
export const keepsCopy = (file: LiveFile | undefined): string | undefined => {
  const kept = (file as { kept?: unknown } | undefined)?.kept;
  return typeof kept === "string" && kept ? kept : undefined;
};

let db: Promise<IDBDatabase | undefined> | undefined;
function open(): Promise<IDBDatabase | undefined> {
  db ??= new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(undefined);
    } catch {
      // A browser that keeps nothing: the page waits for its file, as before.
      resolve(undefined);
    }
  });
  return db;
}
function run<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  return open().then(
    (d) =>
      new Promise((resolve) => {
        if (!d) return resolve(undefined);
        try {
          const req = work(d.transaction(STORE, mode).objectStore(STORE));
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => resolve(undefined);
        } catch {
          resolve(undefined);
        }
      }),
  );
}

/** The person signed out: nothing of theirs is kept or shown from here on, until somebody is signed in again. */
let out = false;
const left = new Set<() => void>();
/** Calls `fn` as the person signs out: what the page shows of a copy goes. */
export const onLeft = (fn: () => void): (() => void) => (left.add(fn), () => void left.delete(fn));
addEventListener("message", (e: MessageEvent<{ type?: unknown } | null>) => {
  if (e.source !== window.parent) return;
  if (e.data?.type === "alto:signed-in") out = false;
  if (e.data?.type !== "alto:signing-out") return;
  out = true;
  if (due) clearTimeout(due.timer);
  due = undefined;
  void run("readwrite", (s) => s.clear());
  for (const fn of left) fn();
});

/** The copy kept of the file `id`, if any. */
export const readCopy = async <T>(id: string): Promise<Copy<T> | undefined> => (out ? undefined : run<Copy<T> | undefined>("readonly", (s) => s.get(id)));

let due: { id: string; value: unknown; timer: ReturnType<typeof setTimeout> } | undefined;
function write() {
  const now = due;
  if (!now) return;
  clearTimeout(now.timer);
  due = undefined;
  void run("readwrite", (s) => s.put({ at: Date.now(), value: now.value } satisfies Copy<unknown>, now.id));
}
/** Keeps `value` as what the file `id` shows now: a moment after its last change, and as the page goes. */
export function keepCopy(id: string, value: unknown): void {
  if (out) return;
  if (due) clearTimeout(due.timer);
  due = { id, value, timer: setTimeout(write, WAIT_MS) };
}
onPageAway(write);

/** The file `id` is no longer the person's to read, or is gone: so is its copy. */
export function dropCopy(id: string): void {
  if (due?.id === id) (clearTimeout(due.timer), (due = undefined));
  void run("readwrite", (s) => s.delete(id));
}
