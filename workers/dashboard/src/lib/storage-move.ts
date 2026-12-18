// The shell's IndexedDB databases under their Alto names (AUI-1105): "appos" is "alto", "appos-kept" "alto-kept" (the
// Board's drafts, uploads on their way and device keys) and "appos-dev" "alto-dev". Each moves once, before this tab
// opens any of them (db.ts connection): its stores, as the old one has them, then every record, then a check that each
// is there; only then is the move marked done (localStorage MOVED) and the old one deleted. One tab moves at a time (a
// Web Lock); the others wait for it.
//
// A move that fails (a full quota, a crash, a closed tab) never leaves a half-filled database in use: this tab keeps
// the old name (nameFor), the failure is filed (fileShellError "storage-move"), and the next start drops the partial
// new database and copies again from the old one. Once the move is marked done, an old database seen again was written
// by a tab still on the previous build: what it holds that the new one lacks is added, the rest of the new one kept. A CryptoKey (a device key) moves as the
// browser clones it, its private key still not extractable. localStorage and sessionStorage keys move in the page's
// first script (startup.ts STARTUP).
//
// Remove after Mar 15, 2027: a device not opened by then starts with empty databases under the new names.

const MOVES: [from: string, to: string][] = [
  ["appos", "alto"],
  ["appos-kept", "alto-kept"],
  ["appos-dev", "alto-dev"],
];

let moved: Promise<void> | undefined;
/** The databases whose move failed in this tab: it keeps their old names. */
const kept = new Set<string>();
/** Marks a database's move done (and so its new name in use), in localStorage. */
const MOVED = (to: string) => `alto:storage-moved:${to}`;

/** The name to open for `to`: its old one when its move failed in this tab. Call after moveShellStorage. */
export function nameFor(to: string): string {
  return kept.has(to) ? MOVES.find(([, t]) => t === to)![0] : to;
}

/** Moves the databases (once per tab; every opener waits for it). A move that fails leaves the old database for the next start. */
export function moveShellStorage(): Promise<void> {
  moved ??= (async () => {
    if (typeof indexedDB === "undefined" || typeof indexedDB.databases !== "function") return;
    const run = async () => {
      const names = new Set((await indexedDB.databases()).map((d) => d.name));
      for (const [from, to] of MOVES) {
        if (!names.has(from)) continue;
        await moveDatabase(from, to, names.has(to)).catch((e: unknown) => {
          kept.add(to);
          void import("./error-filing").then((m) => m.fileShellError("storage-move", `Moving ${from} failed (${e instanceof DOMException ? e.name : "check"})`), () => {});
        });
      }
    };
    if (navigator.locks) await navigator.locks.request("alto:storage-move", run);
    else await run();
  })();
  return moved;
}

const request = <T>(r: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });

function open(name: string, version?: number, upgrade?: (db: IDBDatabase) => void): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = version === undefined ? indexedDB.open(name) : indexedDB.open(name, version);
    r.onupgradeneeded = () => upgrade?.(r.result);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.onblocked = () => reject(new Error(`${name} is held by another tab.`));
  });
}

const settled = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error("aborted"));
  });

const isDone = (to: string) => {
  try {
    return localStorage.getItem(MOVED(to)) === "1";
  } catch {
    return false;
  }
};

/** One database, `from` into `to` (`exists`: whether `to` is there): copied, checked, marked done, then `from` deleted. */
export async function moveDatabase(from: string, to: string, exists: boolean): Promise<void> {
  const done = isDone(to);
  // Not done: a `to` there is a partial one from a move that failed, never used. It goes, and the copy starts over.
  if (exists && !done) {
    await request(indexedDB.deleteDatabase(to) as unknown as IDBRequest<unknown>);
    exists = false;
  }
  const old = await open(from);
  try {
    const stores = [...old.objectStoreNames];
    const shape = new Map<string, { keyPath: string | string[] | null; autoIncrement: boolean; indexes: { name: string; keyPath: string | string[]; unique: boolean; multiEntry: boolean }[] }>();
    if (stores.length) {
      const tx = old.transaction(stores);
      for (const s of stores) {
        const store = tx.objectStore(s);
        shape.set(s, {
          keyPath: store.keyPath,
          autoIncrement: store.autoIncrement,
          indexes: [...store.indexNames].map((n) => {
            const i = store.index(n);
            return { name: n, keyPath: i.keyPath, unique: i.unique, multiEntry: i.multiEntry };
          }),
        });
      }
    }
    // The new database at the old one's version, with its stores, all made in one upgrade: the shell's own opener then
    // upgrades it as it would have the old one. On a retry it is there already, stores and all.
    const target = exists
      ? await open(to)
      : await open(to, old.version, (db) => {
          for (const s of stores) {
            const { keyPath, autoIncrement, indexes } = shape.get(s)!;
            const store = db.createObjectStore(s, { keyPath, autoIncrement });
            for (const i of indexes) store.createIndex(i.name, i.keyPath, { unique: i.unique, multiEntry: i.multiEntry });
          }
        });
    try {
      for (const s of stores) {
        const records: { key: IDBValidKey; value: unknown }[] = [];
        await new Promise<void>((resolve, reject) => {
          const c = old.transaction(s).objectStore(s).openCursor();
          c.onsuccess = () => {
            const cursor = c.result;
            if (!cursor) return resolve();
            records.push({ key: cursor.primaryKey, value: cursor.value });
            cursor.continue();
          };
          c.onerror = () => reject(c.error);
        });
        const inline = shape.get(s)!.keyPath !== null;
        const tx = target.transaction(s, "readwrite");
        const store = tx.objectStore(s);
        for (const { key, value } of records) {
          const add = inline ? store.add(value) : store.add(value, key);
          // Already there: what the new database holds wins.
          add.onerror = (e) => {
            e.preventDefault();
            e.stopPropagation();
          };
        }
        await settled(tx);
        const check = target.transaction(s).objectStore(s);
        const here = await Promise.all(records.map(({ key }) => request(check.getKey(key))));
        if (here.some((k) => k === undefined)) throw new Error(`${from}: a record didn't move.`);
      }
    } finally {
      target.close();
    }
  } catch (e) {
    // Never left half-filled for a later open: dropped now (and, if that fails, at the next start, as not done).
    if (!done) indexedDB.deleteDatabase(to);
    throw e;
  } finally {
    old.close();
  }
  try {
    localStorage.setItem(MOVED(to), "1");
  } catch {}
  // A tab on the previous build lets go of it (its versionchange); until then the delete waits, and this tab goes on.
  const deleting = request(indexedDB.deleteDatabase(from) as unknown as IDBRequest<unknown>);
  await Promise.race([deleting, new Promise((resolve) => setTimeout(resolve, 3_000))]);
}
