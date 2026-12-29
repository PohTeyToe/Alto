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
  /** The open database, while no other page wants it changed. */
  let conn: IDBDatabase | undefined;
  let opening: Promise<void> | undefined;
  /** An open waits on a page of an older build: until that ends, another open would only wait behind it. */
  let stuck = false;
  /** One open, at `version` or as the database is. It never waits on another page: where one holds an older version open (`onblocked`), there is none for now, and the one that comes once that page is gone is taken then. */
  const once = (version?: number) =>
    new Promise<IDBDatabase | undefined>((resolve) => {
      try {
        const req = indexedDB.open(COPIES + name, version);
        // A new database, or one a build of Pages made with a store of another name (on main for an hour of Dec 29, 2026).
        req.onupgradeneeded = () => {
          for (const old of [...req.result.objectStoreNames]) if (old !== STORE) req.result.deleteObjectStore(old);
          if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
        };
        req.onblocked = () => ((stuck = true), resolve(undefined));
        req.onsuccess = () => {
          stuck = false;
          const d = req.result;
          // Another page wants it changed, or erased: it is let go at once, and opened again when next asked for.
          d.onversionchange = () => {
            d.close();
            if (conn === d) conn = undefined;
          };
          d.onclose = () => void (conn === d && (conn = undefined));
          conn = d.objectStoreNames.contains(STORE) ? d : undefined;
          if (!conn) d.close();
          resolve(d);
        };
        req.onerror = () => ((stuck = false), resolve(undefined));
      } catch {
        resolve(undefined);
      }
    });
  /**
   * As it is, whatever its version: a database that has the store (Mail's, from any build) is never changed, so no page of
   * an older build that still has it open is in the way. Only one without the store is opened again one version up.
   */
  const open = async (): Promise<IDBDatabase | undefined> => {
    if (conn || stuck) return conn;
    opening ??= (async () => {
      const d = await once();
      if (d && !conn) await once(d.version + 1);
    })().finally(() => (opening = undefined));
    await opening;
    return conn;
  };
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
