// An app can declare its DID in its web app manifest, in a namespaced
// member (the standard "id" must stay a same-origin URL):
//   "appos": { "did": "did:web:simonfarshid.com:apps:todo",
//              "update": "https://simonfarshid.com/apps/todo/updates.json" }
// When present, the signed bundle's webBundleId must equal the did.
// "update" is where appOS looks for newer versions (src/lib/updates.ts).
// It is signed with the rest of the bundle, so only the publisher can set
// it; a newer signed version may change it.
//
// The manifest's "version" (as in Isolated Web Apps: "1.2.3", up to four
// dot-separated integers) protects against rollback: the sandbox remembers
// the highest version each origin ran and refuses older ones. A missing
// version counts as 0, so apps without one can be updated freely but give
// no rollback protection.
// No DOMParser: this runs in the sandbox's boot page, workers and Node.
import { Bundle } from "wbn";

function pathOf(url: string, base = "/"): string {
  return new URL(url, new URL(base, "https://bundle.invalid/")).pathname;
}

/** appos.backend: code the cloud runs for this app (docs/backend.md). */
export interface BackendInfo {
  /** The backend's entry module, a path inside the bundle ("backend.js"). */
  main: string;
  /** Durable Object classes main exports, each one a kind of instance. */
  classes: string[];
  /** Clients older than this version are asked to update before they connect. */
  minClient?: string;
}

export interface ManifestInfo {
  /** appos.did; non-strings are stringified so they never match a DID. */
  did?: string;
  /** "version", if present (validated by parseVersion). */
  version?: string;
  /** appos.update: the update manifest URL, if it is a string. */
  update?: string;
  /** appos.backend, when it is well formed. */
  backend?: BackendInfo;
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

/** Validates appos.backend and appos.network; never throws. */
export function parseBackend(appos: Record<string, unknown>): Pick<ManifestInfo, "backend" | "backendError" | "network"> {
  const out: Pick<ManifestInfo, "backend" | "backendError" | "network"> = {};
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
  if (!("backend" in appos)) return out;
  const b = appos.backend as { main?: unknown; classes?: unknown; minClient?: unknown } | null;
  if (!b || typeof b !== "object") {
    out.backendError = "appos.backend must be { main, classes }.";
    return out;
  }
  const main = typeof b.main === "string" ? b.main.replace(/^\/+/, "") : undefined;
  if (!main || !MODULE_PATH.test(main) || main.split("/").includes("..")) {
    out.backendError = "appos.backend.main must be a .js path inside the bundle, like backend.js.";
    return out;
  }
  if (
    !Array.isArray(b.classes) ||
    b.classes.length === 0 ||
    b.classes.length > MAX_BACKEND_CLASSES ||
    !b.classes.every((c) => typeof c === "string" && CLASS_NAME.test(c)) ||
    new Set(b.classes).size !== b.classes.length
  ) {
    out.backendError = `appos.backend.classes must list 1 to ${MAX_BACKEND_CLASSES} exported class names, like ["Room"].`;
    return out;
  }
  if (b.minClient !== undefined && (typeof b.minClient !== "string" || !parseVersion(b.minClient))) {
    out.backendError = "appos.backend.minClient must be a version like 1.2.0.";
    return out;
  }
  if (!out.backendError) {
    out.backend = {
      main,
      classes: b.classes as string[],
      ...(typeof b.minClient === "string" ? { minClient: b.minClient } : {}),
    };
  }
  return out;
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
    if (m.appos && typeof m.appos === "object" && ("backend" in m.appos || "network" in m.appos)) {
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

/** "1.2.3" -> [1, 2, 3]. Undefined if it is not 1–4 dot-separated integers. */
export function parseVersion(v: string): number[] | undefined {
  if (!/^(0|[1-9][0-9]{0,8})(\.(0|[1-9][0-9]{0,8})){0,3}$/.test(v)) return undefined;
  return v.split(".").map(Number);
}

/** Compares versions; missing parts are 0 ("1" == "1.0"). */
export function compareVersions(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d) return Math.sign(d);
  }
  return 0;
}

/** The manifest's appos.did, read from a .wbn. */
export function manifestDid(wbn: Uint8Array): string | undefined {
  return readManifest(wbn).did;
}
