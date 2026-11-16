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

/**
 * A dropped or picked file (browsers expose only its name), a URL, an
 * `appos push` slot, or a promoted dev app's name.
 */
export interface AppSource {
  kind: "file" | "url" | "push" | "dev";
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
/** Small records next to the apps, such as the home screen order. */
const META = "meta";
const ORDER_KEY = "home-order";

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

let dbPromise: Promise<IDBDatabase> | undefined;
function db(): Promise<IDBDatabase> {
  if (!dbPromise) {
    const open = indexedDB.open(DB_NAME, 2);
    open.onupgradeneeded = (e) => {
      if (e.oldVersion < 1) open.result.createObjectStore(STORE, { keyPath: "id" });
      if (e.oldVersion < 2) open.result.createObjectStore(META);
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

async function store(mode: IDBTransactionMode, name = STORE) {
  return (await db()).transaction(name, mode).objectStore(name);
}

const BASE32 = "abcdefghijklmnopqrstuvwxyz234567";

export function randomKey(): string {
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

function readMetaOrThrow(bundle: ArrayBuffer) {
  try {
    return readBundleMeta(new Uint8Array(bundle));
  } catch (error) {
    throw new Error(
      `Not a valid Web Bundle: ${error instanceof Error ? error.message : error}`,
    );
  }
}

export async function installBundle(
  bundle: ArrayBuffer,
  source: AppSource,
): Promise<AppSummary> {
  const meta = readMetaOrThrow(bundle);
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

/**
 * Replaces an installed app's bundle, keeping its id, sandbox key and place
 * on the home screen. Open copies of the app reload with the new bundle.
 */
export async function replaceBundle(
  id: string,
  bundle: ArrayBuffer,
  source?: AppSource,
): Promise<AppSummary> {
  const meta = readMetaOrThrow(bundle);
  const s = await store("readwrite");
  const existing = (await req(s.get(id))) as InstalledApp | undefined;
  if (!existing) throw new Error(`No installed app with id ${id}`);
  const app: InstalledApp = {
    ...existing,
    name: meta.name ?? existing.name,
    icon: meta.icon,
    source: source ?? existing.source,
    size: bundle.byteLength,
    bundle,
    hash: await sha256Hex(bundle),
    sandbox: undefined,
  };
  await req((await store("readwrite")).put(app));
  notifyAppsChanged();
  const { bundle: _, ...summary } = app;
  return summary;
}

/**
 * Installs a bundle, or updates the app that came from the same source
 * (same `appos push` slot, same dev app). Returns whether it was an update.
 */
export async function installOrUpdate(
  bundle: ArrayBuffer,
  source: AppSource,
): Promise<{ app: AppSummary; updated: boolean }> {
  const match = (await listApps()).find(
    (a) =>
      typeof a.source === "object" &&
      a.source?.kind === source.kind &&
      a.source.value === source.value,
  );
  if (match) return { app: await replaceBundle(match.id, bundle, source), updated: true };
  return { app: await installBundle(bundle, source), updated: false };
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
  return sortApps(
    all.map(({ bundle: _, ...summary }) => summary),
    await getAppOrder(),
  );
}

/**
 * Orders apps by the saved home screen order. Apps missing from it, such as
 * new installs, go at the end by install time.
 */
export function sortApps<T extends Pick<AppSummary, "id" | "addedAt">>(
  apps: T[],
  order: string[],
): T[] {
  const rank = new Map(order.map((id, i) => [id, i]));
  return [...apps].sort((a, b) => {
    const ra = rank.get(a.id) ?? Infinity;
    const rb = rank.get(b.id) ?? Infinity;
    return ra === rb ? a.addedAt - b.addedAt : ra - rb;
  });
}

/** App ids in home screen order, as last saved. */
export async function getAppOrder(): Promise<string[]> {
  const ids = await req((await store("readonly", META)).get(ORDER_KEY));
  return Array.isArray(ids) ? ids : [];
}

/** Saves the home screen order. */
export async function setAppOrder(ids: string[]): Promise<void> {
  await req((await store("readwrite", META)).put([...ids], ORDER_KEY));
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
