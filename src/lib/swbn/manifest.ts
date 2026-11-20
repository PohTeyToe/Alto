// An app can declare its DID in its web app manifest, in a namespaced
// member (the standard "id" must stay a same-origin URL):
//   "appos": { "did": "did:web:simonfarshid.com:apps:todo",
//              "update": "https://simonfarshid.com/apps/todo/updates.json" }
// When present, the signed bundle's webBundleId must equal the did.
// "update" is where appOS looks for newer versions (src/lib/updates.ts).
// It is signed with the rest of the bundle, so only the publisher can set
// it; a newer signed version may change it.
//
// "version" is what App info shows. "appos.build" (a positive integer that
// goes up with every published build) orders builds: the sandbox remembers
// the highest build each origin ran and refuses older ones (release.ts).
// Apps without a build order by a dot-number version ("1.2.3", up to four
// integers), as before; a missing version counts as 0, so such apps can be
// updated freely but give no rollback protection.
// "appos.channels" names more update feeds, like { "beta": "https://…" };
// the default feed (appos.update) is the "stable" channel.
// No DOMParser: this runs in the sandbox's boot page, workers and Node.
import { Bundle } from "wbn";
import { parseBuild, parseVersion } from "./release";

export { compareVersions, parseVersion } from "./release";

function pathOf(url: string, base = "/"): string {
  return new URL(url, new URL(base, "https://bundle.invalid/")).pathname;
}

/**
 * appos.actors: { Name: { main } }, the app's actors (01-spec/08-web-actors.md).
 * appos.backend ({ main, classes }) is the older form of the same thing:
 * each class is an actor whose main is backend.main. Both normalize to
 * BackendInfo, so the cloud runs either the same way.
 */
export type ActorsInfo = Record<string, { main: string }>;

/** appos.backend: code the cloud runs for this app (docs/backend.md). */
export interface BackendInfo {
  /** The backend's entry module, a path inside the bundle ("backend.js"). */
  main: string;
  /** Durable Object classes main exports, each one a kind of instance. */
  classes: string[];
  /**
   * Clients older than this are asked to update before they connect: a
   * build number, or a dot-version for apps without builds.
   */
  minClient?: string | number;
}

export interface ManifestInfo {
  /** appos.did; non-strings are stringified so they never match a DID. */
  did?: string;
  /** "version", if present (validated by verifyBundle, see release.ts). */
  version?: string;
  /** appos.build, if present and a positive integer. */
  build?: number;
  /** Why appos.build was refused, when it is present but malformed. */
  buildError?: string;
  /** appos.channels: more update feeds by name (the default is appos.update). */
  channels?: Record<string, string>;
  /** appos.update: the update manifest URL, if it is a string. */
  update?: string;
  /** appos.backend, or appos.actors in the same shape, when well formed. */
  backend?: BackendInfo;
  /** The app's actors, from appos.actors or from appos.backend's classes. */
  actors?: ActorsInfo;
  /** Why appos.backend was refused, when it is present but malformed. */
  backendError?: string;
  /**
   * appos.network: the hosts the backend may fetch (https only), or "none".
   * Missing means "none": a backend reaches nothing it did not declare.
   */
  network?: "none" | string[];
}

const MODULE_PATH = /^(?:[A-Za-z0-9_-][A-Za-z0-9._-]*\/)*[A-Za-z0-9_-][A-Za-z0-9._-]*\.m?js$/;
const CLASS_NAME = /^[A-Z][A-Za-z0-9_]{0,63}$/;
const HOST = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/;
export const MAX_BACKEND_CLASSES = 16;
export const MAX_NETWORK_HOSTS = 32;

const cleanMain = (m: unknown) => {
  const main = typeof m === "string" ? m.replace(/^\/+/, "") : undefined;
  return main && MODULE_PATH.test(main) && !main.split("/").includes("..") ? main : undefined;
};

/**
 * appos.actors: { Name: { main } }. v1 runs one bundled module per app, so
 * every actor names the same main. Returns the normalized actors or an error.
 */
export function parseActors(v: unknown): { actors: ActorsInfo; main: string } | { error: string } {
  if (!v || typeof v !== "object" || Array.isArray(v)) return { error: 'appos.actors must be { "Name": { "main": "actor.js" } }.' };
  const entries = Object.entries(v as Record<string, unknown>);
  if (entries.length === 0 || entries.length > MAX_BACKEND_CLASSES) {
    return { error: `appos.actors must list 1 to ${MAX_BACKEND_CLASSES} actors.` };
  }
  const actors: ActorsInfo = {};
  let main: string | undefined;
  for (const [name, a] of entries) {
    if (!CLASS_NAME.test(name)) return { error: `appos.actors: "${name}" is not a class name, like Board.` };
    const m = cleanMain(a && typeof a === "object" ? (a as { main?: unknown }).main : undefined);
    if (!m) return { error: `appos.actors.${name}.main must be a .js path inside the bundle, like actor.js.` };
    if (main !== undefined && m !== main) return { error: "appos.actors: every actor must name the same main module for now." };
    main = m;
    actors[name] = { main: m };
  }
  return { actors, main: main! };
}

/** Validates appos.backend, appos.actors and appos.network; never throws. */
export function parseBackend(appos: Record<string, unknown>): Pick<ManifestInfo, "backend" | "backendError" | "network" | "actors"> {
  const out: Pick<ManifestInfo, "backend" | "backendError" | "network" | "actors"> = {};
  const net = appos.network;
  if (net === undefined || net === "none") out.network = "none";
  else if (
    Array.isArray(net) &&
    net.length <= MAX_NETWORK_HOSTS &&
    net.every((h) => typeof h === "string" && HOST.test(h))
  ) {
    out.network = [...new Set(net as string[])];
  } else {
    out.backendError = `appos.network must be "none" or a list of up to ${MAX_NETWORK_HOSTS} lowercase host names.`;
  }
  const hasBackend = "backend" in appos;
  if (!hasBackend && !("actors" in appos)) return out;
  let actors: { actors: ActorsInfo; main: string } | undefined;
  if ("actors" in appos) {
    const r = parseActors(appos.actors);
    if ("error" in r) {
      out.backendError = r.error;
      return out;
    }
    actors = r;
  }
  // With appos.actors, appos.backend is optional and may carry only minClient.
  const b = (hasBackend ? appos.backend : {}) as { main?: unknown; classes?: unknown; minClient?: unknown } | null;
  if (!b || typeof b !== "object") {
    out.backendError = "appos.backend must be { main, classes }.";
    return out;
  }
  const main = b.main === undefined && actors ? actors.main : cleanMain(b.main);
  if (!main) {
    out.backendError = "appos.backend.main must be a .js path inside the bundle, like backend.js.";
    return out;
  }
  if (actors && main !== actors.main) {
    out.backendError = "appos.backend.main and appos.actors must name the same module.";
    return out;
  }
  if (
    !(b.classes === undefined && actors) &&
    (!Array.isArray(b.classes) ||
      b.classes.length === 0 ||
      b.classes.length > MAX_BACKEND_CLASSES ||
      !b.classes.every((c) => typeof c === "string" && CLASS_NAME.test(c)) ||
      new Set(b.classes).size !== b.classes.length)
  ) {
    out.backendError = `appos.backend.classes must list 1 to ${MAX_BACKEND_CLASSES} exported class names, like ["Room"].`;
    return out;
  }
  const classes = [...new Set([...Object.keys(actors?.actors ?? {}), ...((b.classes as string[] | undefined) ?? [])])];
  if (classes.length > MAX_BACKEND_CLASSES) {
    out.backendError = `appos.actors and appos.backend.classes name more than ${MAX_BACKEND_CLASSES} classes.`;
    return out;
  }
  if (
    b.minClient !== undefined &&
    !(typeof b.minClient === "string" && parseVersion(b.minClient)) &&
    parseBuild(b.minClient) === undefined
  ) {
    out.backendError = "appos.backend.minClient must be a build number, or a version like 1.2.0.";
    return out;
  }
  if (!out.backendError) {
    out.backend = {
      main,
      classes,
      ...(b.minClient !== undefined ? { minClient: b.minClient as string | number } : {}),
    };
    out.actors = Object.fromEntries(classes.map((c) => [c, { main }]));
  }
  return out;
}

/** A channel name: lowercase, like "beta" or "dev". */
export const CHANNEL_NAME = /^[a-z][a-z0-9-]{0,31}$/;
/** The channel appos.update is. */
export const DEFAULT_CHANNEL = "stable";
export const MAX_CHANNELS = 8;

/**
 * appos.channels: { name: feed URL }. Malformed entries, and "stable" (that
 * is appos.update), are dropped; the URLs are checked when used.
 */
export function parseChannels(v: unknown): Record<string, string> | undefined {
  if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
  const out: Record<string, string> = {};
  for (const [name, url] of Object.entries(v as Record<string, unknown>)) {
    if (Object.keys(out).length >= MAX_CHANNELS) break;
    if (name === DEFAULT_CHANNEL || !CHANNEL_NAME.test(name)) continue;
    if (typeof url !== "string" || url.length === 0 || url.length > 2048) continue;
    out[name] = url;
  }
  return Object.keys(out).length ? out : undefined;
}

/** Reads the app's manifest from a .wbn: the <link rel=manifest>, else
 * /manifest.webmanifest or /manifest.json. */
export function readManifest(wbn: Uint8Array): ManifestInfo {
  const bundle = new Bundle(wbn);
  const byPath = new Map(bundle.urls.map((u) => [pathOf(u), u]));
  const text = (path: string) => {
    const url = byPath.get(path);
    if (!url) return undefined;
    const res = bundle.getResponse(url);
    return res.status === 200 ? new TextDecoder().decode(res.body) : undefined;
  };
  const primary = pathOf(bundle.primaryURL ?? "/");
  const html = text(primary) ?? text("/index.html") ?? "";
  const candidates: string[] = [];
  for (const tag of html.match(/<link\b[^>]*>/gi) ?? []) {
    const rel = /\brel\s*=\s*["']?([^"'>]+)/i.exec(tag)?.[1] ?? "";
    const href = /\bhref\s*=\s*["']?([^"'\s>]+)/i.exec(tag)?.[1];
    if (href && rel.toLowerCase().split(/\s+/).includes("manifest")) candidates.push(pathOf(href, primary));
  }
  candidates.push("/manifest.webmanifest", "/manifest.json");
  for (const path of candidates) {
    const json = text(path);
    if (json === undefined) continue;
    let m: { appos?: { did?: unknown; update?: unknown } & Record<string, unknown>; version?: unknown };
    try {
      m = JSON.parse(json);
    } catch {
      continue;
    }
    if (!m || typeof m !== "object") continue;
    const out: ManifestInfo = {};
    if (m.appos && typeof m.appos === "object" && "did" in m.appos) {
      out.did = typeof m.appos.did === "string" ? m.appos.did : JSON.stringify(m.appos.did);
    }
    if (m.appos && typeof m.appos === "object" && typeof m.appos.update === "string") {
      out.update = m.appos.update;
    }
    if (m.version !== undefined) out.version = typeof m.version === "string" ? m.version : JSON.stringify(m.version);
    if (m.appos && typeof m.appos === "object" && "build" in m.appos) {
      const build = parseBuild(m.appos.build);
      if (build === undefined) out.buildError = "appos.build must be a whole number from 1 to 2147483647.";
      else out.build = build;
    }
    if (m.appos && typeof m.appos === "object" && "channels" in m.appos) {
      const channels = parseChannels(m.appos.channels);
      if (channels) out.channels = channels;
    }
    if (m.appos && typeof m.appos === "object" && ("backend" in m.appos || "actors" in m.appos || "network" in m.appos)) {
      Object.assign(out, parseBackend(m.appos));
    }
    return out;
  }
  return {};
}

/** One file of a .wbn by path ("/backend.js"), or undefined if it has none. */
export function readBundleFile(wbn: Uint8Array, path: string): Uint8Array | undefined {
  const bundle = new Bundle(wbn);
  const want = pathOf(path);
  const url = bundle.urls.find((u) => pathOf(u) === want);
  if (!url) return undefined;
  const res = bundle.getResponse(url);
  return res.status === 200 ? res.body : undefined;
}

/** The manifest's appos.did, read from a .wbn. */
export function manifestDid(wbn: Uint8Array): string | undefined {
  return readManifest(wbn).did;
}
