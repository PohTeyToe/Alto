// The dashboard's IndexedDB ("appos").
//   v1  apps   installed apps
//   v2  meta   small records, such as the home screen order
//   v3  keys   signing keys for apps made on this device (non-extractable)
//   v4  grains the user's files: app instances that reference app code in `apps`
// Apps from v1/v2 hold unsigned bundles; apps.ts signs them on first read.

export const DB_NAME = "appos";
export const APPS = "apps";
export const META = "meta";
export const KEYS = "keys";
export const GRAINS = "grains";

export function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

let dbPromise: Promise<IDBDatabase> | undefined;
export function db(): Promise<IDBDatabase> {
  if (!dbPromise) {
    const open = indexedDB.open(DB_NAME, 4);
    open.onupgradeneeded = (e) => {
      if (e.oldVersion < 1) open.result.createObjectStore(APPS, { keyPath: "id" });
      if (e.oldVersion < 2) open.result.createObjectStore(META);
      if (e.oldVersion < 3) open.result.createObjectStore(KEYS, { keyPath: "did" });
      if (e.oldVersion < 4) open.result.createObjectStore(GRAINS, { keyPath: "id" });
    };
    dbPromise = req(open).then((d) => {
      // Let a newer tab upgrade the schema instead of blocking it.
      d.onversionchange = () => {
        d.close();
        dbPromise = undefined;
      };
      return d;
    });
  }
  return dbPromise;
}

/** Test hook: forget the open connection (after swapping `indexedDB`). */
export function resetDb() {
  dbPromise = undefined;
}

export async function store(mode: IDBTransactionMode, name = APPS) {
  return (await db()).transaction(name, mode).objectStore(name);
}
