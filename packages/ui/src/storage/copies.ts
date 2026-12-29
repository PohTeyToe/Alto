// An app's own copies of what a file showed (IndexedDB, the app's origin only), so that its page has something to show
// while the file can't be reached: offline, its host away. Best effort: a browser that keeps nothing (a private window)
// just has none. Each copy is `{ at, value }` under a key the app chooses; the origin is the app's for every file and
// every person who signs in on this browser, so the key says whose and which file's it is (Mail: the file's LiveWorker
// and a name; Pages: the key Alto's shell gives for one person and one file, apps/pages/src/kept-copy.ts).
//
// As the person signs out they all go: here while the app is open, else by Alto, which empties every database whose
// name starts with COPIES (workers/sandbox/src/erase-page.ts). Until somebody is signed in again nothing is kept or read.
import { COPIES } from "./kept-names";

const STORE = "kept";

/** What is kept: `at`, when (ms). */
export type Copy<T> = { at: number; value: T };

/** The copies of the app `name` (its database is COPIES and that). `max`: at most so many, the oldest out first. */
export function copies(name: string, max?: number) {
  let db: Promise<IDBDatabase | undefined> | undefined;
  const open = (): Promise<IDBDatabase | undefined> =>
    (db ??= new Promise((resolve) => {
      try {
        // Version 2: a build of Pages that was on main for an hour of Dec 29, 2026 made its database with a store of another
        // name, where nothing could be read or kept under this one. A store by that name stays as it is (Mail's).
        const req = indexedDB.open(COPIES + name, 2);
        req.onupgradeneeded = () => {
          for (const old of [...req.result.objectStoreNames]) if (old !== STORE) req.result.deleteObjectStore(old);
          if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(undefined);
      } catch {
        resolve(undefined);
      }
    }));
  const run = <T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> =>
    open().then(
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
  /** The person signed out: nothing is kept or read until somebody is signed in again. */
  let out = false;
  const left = new Set<() => void>();
  const clear = async (): Promise<void> => void (await run("readwrite", (s) => s.clear()));
  if (typeof window !== "undefined")
    addEventListener("message", (e: MessageEvent<{ type?: unknown } | null>) => {
      if (e.source !== window.parent) return;
      if (e.data?.type === "alto:signed-in") out = false;
      if (e.data?.type !== "alto:signing-out") return;
      out = true;
      void clear();
      for (const fn of left) fn();
    });
  return {
    /** The copy under `key`, if any. */
    get: async <T>(key: IDBValidKey): Promise<Copy<T> | undefined> => (out ? undefined : run<Copy<T> | undefined>("readonly", (s) => s.get(key))),
    async put(key: IDBValidKey, value: unknown): Promise<void> {
      if (out) return;
      await run("readwrite", (s) => s.put({ at: Date.now(), value } satisfies Copy<unknown>, key));
      if (max === undefined) return;
      const keys = await run<IDBValidKey[]>("readonly", (s) => s.getAllKeys());
      if (!keys || keys.length <= max) return;
      const all = await run<{ at: number }[]>("readonly", (s) => s.getAll());
      if (!all) return;
      const old = keys.map((k, i) => [k, all[i]?.at ?? 0] as const).sort((a, b) => a[1] - b[1]).slice(0, keys.length - max);
      for (const [k] of old) await run("readwrite", (s) => s.delete(k));
    },
    drop: async (key: IDBValidKey): Promise<void> => void (await run("readwrite", (s) => s.delete(key))),
    /** Forgets them all. */
    clear,
    /** Calls `fn` as the person signs out: what the page shows of a copy goes. */
    onLeft: (fn: () => void): (() => void) => (left.add(fn), () => void left.delete(fn)),
  };
}
