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

export interface ManifestInfo {
  /** appos.did; non-strings are stringified so they never match a DID. */
  did?: string;
  /** "version", if present (validated by parseVersion). */
  version?: string;
  /** appos.update: the update manifest URL, if it is a string. */
  update?: string;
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
    let m: { appos?: { did?: unknown; update?: unknown }; version?: unknown };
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
    return out;
  }
  return {};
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
