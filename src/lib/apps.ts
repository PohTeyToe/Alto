import { readBundleMeta } from "./bundle-meta";
import { META, req, store } from "./db";
import { hasKey, signWithKey, signWithNewKey } from "./signing";
import { labelForId, parseDid } from "./swbn/identity";
import { isSigned, isWebBundle, parseSignedBundle, verifySignatures } from "./swbn/integrity";
import { manifestDid } from "./swbn/manifest";

/** An installed app, kept in the dashboard's IndexedDB. */
export interface InstalledApp {
  id: string;
  /** The app's origin label, from its DID (see swbn/identity.ts). */
  key: string;
  /** The app's DID, the signed bundle's webBundleId. */
  bundleId: string;
  /** The did:key of the key in this device's key store that signs it. */
  signedHere?: string;
  name: string;
  /** Icon as a data: URL, from the bundle. Missing means use a monogram. */
  icon?: string;
  /** Where the app came from. Missing on apps installed before it existed. */
  source?: AppSource;
  size: number;
  addedAt: number;
  /** The signed bundle (.swbn). */
  bundle: ArrayBuffer;
  /** SHA-256 of the bundle, hex. */
  hash?: string;
  /** What the app's sandbox origin last confirmed it holds. */
  sandbox?: SandboxState;
  /** The last error the sandbox reported, such as a failed verification. */
  problem?: string;
}

/** What the sandbox origin verified, as it reported it. */
export interface VerifiedSummary {
  id: string;
  method: "key" | "web" | "plc";
  keysChanged: boolean;
  sources: string[];
  offline: boolean;
  verifiedAt: number;
  signers: string[];
}

export interface SandboxState {
  origin: string;
  hash: string;
  primaryPath: string;
  identity?: VerifiedSummary;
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

export interface PublisherInfo {
  text: string;
  verified: boolean;
}

/**
 * Who an app is by: "by simonfarshid.com ✓" (did:web) or "by did:plc:… ✓"
 * once its sandbox verified the DID, "Made on this device" for did:key apps
 * whose key is here (or came from `appos push` here), else "Unverified
 * publisher".
 */
export function publisherLabel(
  app: Pick<AppSummary, "bundleId" | "signedHere" | "source" | "sandbox"> & { verifiedId?: string },
): PublisherInfo {
  const did = parseDid(app.bundleId);
  if (did && did.method !== "key") {
    const verified = (app.verifiedId ?? app.sandbox?.identity?.id) === app.bundleId;
    const who = did.method === "web" ? did.host : did.id;
    return { text: `by ${who}${verified ? " ✓" : ""}`, verified };
  }
  const local = app.signedHere || app.source?.kind === "push" || app.source?.kind === "dev";
  return { text: local ? "Made on this device" : "Unverified publisher", verified: false };
}

function readMetaOrThrow(bundle: Uint8Array) {
  try {
    return readBundleMeta(bundle);
  } catch (error) {
    throw new Error(
      `Not a valid Web Bundle: ${error instanceof Error ? error.message : error}`,
    );
  }
}

/**
 * Turns dropped, fetched or pushed bytes into a signed bundle with a
 * supported DID. Unsigned .wbn files are signed here with a new key (or
 * `reuseKey`, the did:key of the app being updated). Signed bundles
 * are checked enough to give a clear error early; the app's sandbox origin
 * verifies them again, fully, before it runs anything.
 */
async function prepare(bytes: Uint8Array, reuseKey?: string) {
  let bundle = bytes;
  let signedHere: string | undefined;
  if (!isSigned(bytes)) {
    if (!isWebBundle(bytes)) throw new Error("Not an app bundle (.swbn or .wbn).");
    const declared = manifestDid(bytes);
    if (declared && !(declared.startsWith("did:key:") && (await hasKey(declared)))) {
      throw new Error(
        `This app's manifest says it is ${declared} (appos.did). Install the .swbn its publisher signed, or remove appos.did to install it as your own app.`,
      );
    }
    if (declared) reuseKey = declared;
    if (reuseKey) {
      bundle = await signWithKey(bytes, reuseKey);
      signedHere = reuseKey;
    } else {
      const made = await signWithNewKey(bytes);
      bundle = made.bundle;
      signedHere = made.did;
    }
  }
  const signed = parseSignedBundle(bundle);
  await verifySignatures(signed);
  const declared = manifestDid(signed.bundle);
  if (declared !== undefined && declared !== signed.webBundleId) {
    throw new Error(`The app's manifest says it is ${declared}, but it is signed as ${signed.webBundleId}.`);
  }
  const parsed = parseDid(signed.webBundleId);
  if (!parsed) {
    throw new Error(`"${signed.webBundleId}" is not a supported DID (did:key, did:web or did:plc).`);
  }
  // A did:key app whose key this device holds (a promoted dev app).
  if (!signedHere && parsed.method === "key" && (await hasKey(parsed.id))) signedHere = parsed.id;
  return {
    bundle: toBuffer(bundle),
    bundleId: signed.webBundleId,
    label: await labelForId(signed.webBundleId),
    signedHere,
    meta: readMetaOrThrow(signed.bundle),
  };
}

function toBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

function fileName(source: AppSource) {
  return source.value.replace(/[?#].*$/, "").replace(/^.*\//, "").replace(/\.s?wbn$/i, "");
}

function summarize(app: InstalledApp): AppSummary {
  const { bundle: _, ...summary } = app;
  return summary;
}

/**
 * Installs a bundle. A signed bundle whose id is already installed updates
 * that app instead, so its origin and data stay.
 */
export async function installBundle(bytes: ArrayBuffer, source: AppSource): Promise<AppSummary> {
  const input = new Uint8Array(bytes);
  if (isSigned(input)) {
    const id = parseSignedBundle(input).webBundleId;
    const existing = (await listApps()).find((a) => a.bundleId === id);
    if (existing) return replaceBundle(existing.id, bytes, source);
  }
  const ready = await prepare(input);
  const app: InstalledApp = {
    id: crypto.randomUUID(),
    key: ready.label,
    bundleId: ready.bundleId,
    signedHere: ready.signedHere,
    name: ready.meta.name ?? fileName(source),
    icon: ready.meta.icon,
    source,
    size: ready.bundle.byteLength,
    addedAt: Date.now(),
    bundle: ready.bundle,
    hash: await sha256Hex(ready.bundle),
  };
  await req((await store("readwrite")).put(app));
  notifyAppsChanged();
  return summarize(app);
}

/**
 * Replaces an installed app's bundle, keeping its id and place on the home
 * screen. An unsigned bundle is signed with the app's own key, so a key app
 * keeps its origin and data. Open copies of the app reload.
 */
export async function replaceBundle(
  id: string,
  bytes: ArrayBuffer,
  source?: AppSource,
): Promise<AppSummary> {
  const existing = await getApp(id);
  if (!existing) throw new Error(`No installed app with id ${id}`);
  const input = new Uint8Array(bytes);
  if (!isSigned(input) && !existing.signedHere) {
    throw new Error(
      `${existing.name} is signed as ${existing.bundleId}; updates must be signed by its publisher.`,
    );
  }
  const ready = await prepare(input, existing.signedHere);
  const app: InstalledApp = {
    ...existing,
    key: ready.label,
    bundleId: ready.bundleId,
    signedHere: ready.signedHere,
    name: ready.meta.name ?? existing.name,
    icon: ready.meta.icon,
    source: source ?? existing.source,
    size: ready.bundle.byteLength,
    bundle: ready.bundle,
    hash: await sha256Hex(ready.bundle),
    sandbox: undefined,
    problem: undefined,
  };
  await req((await store("readwrite")).put(app));
  notifyAppsChanged();
  return summarize(app);
}

/**
 * Installs a bundle, or updates the app with the same id, else the one from
 * the same source (same `appos push` slot). Returns whether it updated.
 */
export async function installOrUpdate(
  bundle: ArrayBuffer,
  source: AppSource,
): Promise<{ app: AppSummary; updated: boolean }> {
  const apps = await listApps();
  const bytes = new Uint8Array(bundle);
  const id = isSigned(bytes) ? parseSignedBundle(bytes).webBundleId : undefined;
  const match =
    (id && apps.find((a) => a.bundleId === id)) ||
    apps.find(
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

/** Installs a dropped or picked .swbn or .wbn file. */
export async function installFromFile(file: File): Promise<AppSummary> {
  if (!/\.s?wbn$/i.test(file.name)) {
    throw new Error("Only app bundles (.swbn or .wbn) can be installed.");
  }
  return installBundle(await file.arrayBuffer(), { kind: "file", value: file.name });
}

let migration: Promise<void> | undefined;
/**
 * Apps installed before signing hold unsigned bundles on random origins.
 * Each is signed once with a new key and moves to its did:key origin; data on
 * the old origin is left behind.
 */
function migrated(): Promise<void> {
  migration ??= (async () => {
    const all = (await req((await store("readonly")).getAll())) as InstalledApp[];
    for (const app of all.filter((a) => !a.bundleId)) {
      try {
        const { bundle, did } = await signWithNewKey(new Uint8Array(app.bundle));
        const buf = toBuffer(bundle);
        const next: InstalledApp = {
          ...app,
          key: await labelForId(did),
          bundleId: did,
          signedHere: did,
          bundle: buf,
          size: buf.byteLength,
          hash: await sha256Hex(buf),
          sandbox: undefined,
        };
        await req((await store("readwrite")).put(next));
      } catch (error) {
        console.warn(`[appos] could not sign ${app.name}; removing it`, error);
        await req((await store("readwrite")).delete(app.id));
      }
    }
  })().catch((error) => {
    migration = undefined;
    throw error;
  });
  return migration;
}

/** Test hook: run the pre-signing migration again on the next read. */
export function resetMigration() {
  migration = undefined;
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
  await migrated();
  const all = (await req((await store("readonly")).getAll())) as InstalledApp[];
  return sortApps(all.map(summarize), await getAppOrder());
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

const ORDER_KEY = "home-order";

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
  await migrated();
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
  patch: Partial<Pick<InstalledApp, "hash" | "sandbox" | "problem">>,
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
