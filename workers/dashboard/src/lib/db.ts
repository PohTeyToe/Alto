// The dashboard's IndexedDB ("appos").
//   v1  apps   installed apps
//   v2  meta   small records, such as the home screen order
//   v3  keys   signing keys for apps made on this device (non-extractable)
//   v4  live files the user's files: app instances that reference app code in `apps`
//   v5  liveFiles  v4's `grains`, renamed (the LiveFile rename): its records move over; in meta,
//       "grains-removed:<app>" keys become "live-files-removed:<app>" and "actor-hosts" becomes "hosts"

const DB_NAME = "appos"; // stored under its name from before the Alto rename, so it stays
export const APPS = "apps";
export const META = "meta";
export const KEYS = "keys";
export const LIVE_FILES = "liveFiles";
/** The meta key prefix for an app's deleted live files not yet reported to it (live-files.ts). */
export const REMOVED_PREFIX = "live-files-removed:";
/** The meta key of the hosts this shell is signed in to (live-workers/saved-hosts.ts). */
export const SAVED_HOSTS = "hosts";

export function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

/**
 * A write's request, resolved once its transaction commits. A request's success isn't the write: the browser can still
 * abort the transaction after it (a full storage quota), and nothing is kept.
 */
export function committed<T>(r: IDBRequest<T>): Promise<T> {
  return done(r.transaction!).then(() => r.result);
}

/** Resolves when the transaction commits; rejects with a message people can read when it aborts. */
export function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.addEventListener("complete", () => resolve());
    tx.addEventListener("abort", () => reject(notSaved(tx.error)));
  });
}

function notSaved(error: DOMException | null): Error {
  if (error?.name === "QuotaExceededError") return new Error("Not saved: this device's storage is full");
  return new Error(error?.message ? `Not saved: ${error.message}` : "Not saved");
}

/**
 * A database's one connection in this tab, opened by `open` on first use and again once it is gone: closed for a newer
 * tab's upgrade (versionchange, which it lets go of instead of blocking), or by the browser (site data cleared, its
 * storage failing). `transaction` refuses nothing a closing connection would: a connection that is closing, its close
 * event not here yet, throws InvalidStateError, and then it is forgotten and a new one opened, once (ER-3806).
 * `failBlocked`: an open that another tab blocks fails instead of waiting.
 */
export function connection(open: () => IDBOpenDBRequest, { failBlocked = false } = {}) {
  let held: Promise<IDBDatabase> | undefined;
  const forget = (p: Promise<IDBDatabase>) => {
    if (held === p) held = undefined;
  };
  const db = (): Promise<IDBDatabase> => {
    if (held) return held;
    const opening: Promise<IDBDatabase> = new Promise((resolve, reject) => {
      const r = open();
      r.onsuccess = () => {
        const d = r.result;
        d.onversionchange = () => {
          d.close();
          forget(opening);
        };
        d.onclose = () => forget(opening);
        resolve(d);
      };
      r.onerror = () => reject(r.error ?? new Error("IndexedDB failed."));
      if (failBlocked) r.onblocked = () => reject(new Error("IndexedDB is blocked."));
    });
    held = opening;
    opening.catch(() => forget(opening));
    return opening;
  };
  const transaction = async (names: string | string[], mode: IDBTransactionMode = "readonly"): Promise<IDBTransaction> => {
    const p = db();
    try {
      return (await p).transaction(names, mode);
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "InvalidStateError")) throw e;
      forget(p);
      return (await db()).transaction(names, mode);
    }
  };
  return { db, transaction };
}

/** The shell's database. */
const shell = connection(() => {
  const open = indexedDB.open(DB_NAME, 5);
  open.onupgradeneeded = (e) => {
    if (e.oldVersion < 1) open.result.createObjectStore(APPS, { keyPath: "id" });
    if (e.oldVersion < 2) open.result.createObjectStore(META);
    if (e.oldVersion < 3) open.result.createObjectStore(KEYS, { keyPath: "did" });
    if (e.oldVersion < 5) {
      const files = open.result.createObjectStore(LIVE_FILES, { keyPath: "id" });
      if (e.oldVersion >= 4) migrateToV5(open.result, open.transaction!, files);
    }
  };
  return open;
});
export const db = shell.db;
/** A transaction on the shell's database (connection's: a closing connection is opened again). */
export const transaction = shell.transaction;

/**
 * v4 → v5, inside the upgrade: the `grains` store's records into `liveFiles`, then the store goes; meta's old keys move.
 * Remove Jan 12, 2027, with the `oldVersion >= 4` branch: a browser still at v4 then starts with no local files.
 */
function migrateToV5(d: IDBDatabase, tx: IDBTransaction, files: IDBObjectStore) {
  const grains = tx.objectStore("grains");
  grains.openCursor().onsuccess = (e) => {
    const c = (e.target as IDBRequest<IDBCursorWithValue | null>).result;
    if (!c) return void d.deleteObjectStore("grains");
    files.put(c.value);
    c.continue();
  };
  const meta = tx.objectStore(META);
  meta.openCursor(IDBKeyRange.bound("grains-removed:", "grains-removed:\uffff")).onsuccess = (e) => {
    const c = (e.target as IDBRequest<IDBCursorWithValue | null>).result;
    if (!c) return;
    meta.put(c.value, REMOVED_PREFIX + String(c.key).slice("grains-removed:".length));
    c.delete();
    c.continue();
  };
  meta.get("actor-hosts").onsuccess = (e) => {
    const hosts = (e.target as IDBRequest).result;
    if (hosts === undefined) return;
    meta.put(hosts, SAVED_HOSTS);
    meta.delete("actor-hosts");
  };
}

export async function store(mode: IDBTransactionMode, name = APPS) {
  return (await transaction(name, mode)).objectStore(name);
}
