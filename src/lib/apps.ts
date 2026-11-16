import { readBundleMeta } from "./bundle-meta";

/** An installed app, kept in the dashboard's IndexedDB. */
export interface InstalledApp {
  id: string;
  /** DNS-safe label for the app's sandbox origin. Random until signing lands. */
  key: string;
  name: string;
  /** Icon as a data: URL, from the bundle. Missing means use a monogram. */
  icon?: string;
  /** Where the app came from. Missing on apps installed before it existed. */
  source?: AppSource;
  size: number;
  addedAt: number;
  bundle: ArrayBuffer;
  /** SHA-256 of the bundle, hex. Filled in lazily for older installs. */
  hash?: string;
  /** What the app's sandbox origin last confirmed it holds. */
  sandbox?: SandboxState;
}

export interface SandboxState {
  origin: string;
  hash: string;
  primaryPath: string;
}

/** A dropped or picked file (browsers expose only its name), or a URL. */
export interface AppSource {
  kind: "file" | "url";
  value: string;
}

export type AppSummary = Omit<InstalledApp, "bundle">;

/** Text for where an app came from, falling back to its name. */
export function sourceLabel(app: Pick<InstalledApp, "name" | "source">): string {
  const source = app.source as AppSource | string | undefined;
  // Early builds stored the source as a bare string.
  if (typeof source === "string") return source || app.name;
  return source?.value || app.name;
}

const DB_NAME = "appos";
const STORE = "apps";

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

let dbPromise: Promise<IDBDatabase> | undefined;
function db(): Promise<IDBDatabase> {
  if (!dbPromise) {
    const open = indexedDB.open(DB_NAME, 1);
    open.onupgradeneeded = () =>
      open.result.createObjectStore(STORE, { keyPath: "id" });
    dbPromise = req(open);
  }
  return dbPromise;
}

async function store(mode: IDBTransactionMode) {
  return (await db()).transaction(STORE, mode).objectStore(STORE);
}

const BASE32 = "abcdefghijklmnopqrstuvwxyz234567";

function randomKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let bits = 0;
  let value = 0;
  let out = "";
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
  return out;
}

export async function installBundle(
  bundle: ArrayBuffer,
  source: AppSource,
): Promise<AppSummary> {
  let meta: ReturnType<typeof readBundleMeta>;
  try {
    meta = readBundleMeta(new Uint8Array(bundle));
  } catch (error) {
    throw new Error(
      `Not a valid Web Bundle: ${error instanceof Error ? error.message : error}`,
    );
  }
  const app: InstalledApp = {
    id: crypto.randomUUID(),
    key: randomKey(),
    name: meta.name ?? source.value.replace(/[?#].*$/, "").replace(/^.*\//, "").replace(/\.wbn$/i, ""),
    icon: meta.icon,
    source,
    size: bundle.byteLength,
    addedAt: Date.now(),
    bundle,
    hash: await sha256Hex(bundle),
  };
  await req((await store("readwrite")).put(app));
  notifyAppsChanged();
  const { bundle: _, ...summary } = app;
  return summary;
}

/** Installs a bundle from a URL. The App Store will call this. */
export async function installFromUrl(url: string): Promise<AppSummary> {
  const href = new URL(url, location.href).href;
  return installBundle(await fetchBundle(href), { kind: "url", value: href });
}

/** Installs a dropped or picked .wbn file. */
export async function installFromFile(file: File): Promise<AppSummary> {
  if (!file.name.toLowerCase().endsWith(".wbn")) {
    throw new Error("Only Web Bundles (.wbn) can be installed for now.");
  }
  return installBundle(await file.arrayBuffer(), { kind: "file", value: file.name });
}

const APPS_CHANGED = "appos:apps-changed";

function notifyAppsChanged() {
  window.dispatchEvent(new Event(APPS_CHANGED));
}

/** Calls `fn` whenever an app is installed or removed. */
export function onAppsChanged(fn: () => void): () => void {
  window.addEventListener(APPS_CHANGED, fn);
  return () => window.removeEventListener(APPS_CHANGED, fn);
}

export async function listApps(): Promise<AppSummary[]> {
  const all = (await req((await store("readonly")).getAll())) as InstalledApp[];
  return all
    .map(({ bundle: _, ...summary }) => summary)
    .sort((a, b) => a.addedAt - b.addedAt); // new apps go at the end
}

export async function getApp(id: string): Promise<InstalledApp | undefined> {
  return req((await store("readonly")).get(id));
}

export async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** Merges fields into a stored app, leaving the bundle as it is. */
export async function updateApp(
  id: string,
  patch: Partial<Pick<InstalledApp, "hash" | "sandbox">>,
): Promise<void> {
  const s = await store("readwrite");
  const app = (await req(s.get(id))) as InstalledApp | undefined;
  if (app) await req(s.put({ ...app, ...patch }));
}

export async function removeApp(id: string): Promise<void> {
  await req((await store("readwrite")).delete(id));
  notifyAppsChanged();
}

export async function fetchBundle(url: string): Promise<ArrayBuffer> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Fetch failed: ${res.status} ${res.statusText}`);
  return res.arrayBuffer();
}
