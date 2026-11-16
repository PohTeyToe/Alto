// An app can declare its DID in its web app manifest, in a namespaced
// member (the standard "id" must stay a same-origin URL):
//   "appos": { "did": "did:web:simonfarshid.com:apps:todo" }
// When present, the signed bundle's webBundleId must equal it.
// No DOMParser: this runs in the sandbox's boot page, workers and Node.
import { Bundle } from "wbn";

function pathOf(url: string, base = "/"): string {
  return new URL(url, new URL(base, "https://bundle.invalid/")).pathname;
}

/** The manifest's appos.did, read from a .wbn. Non-strings count as present
 * (and never match), so a malformed declaration can't be skipped. */
export function manifestDid(wbn: Uint8Array): string | undefined {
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
    try {
      const appos = (JSON.parse(json) as { appos?: { did?: unknown } }).appos;
      if (!appos || typeof appos !== "object" || !("did" in appos)) return undefined;
      return typeof appos.did === "string" ? appos.did : JSON.stringify(appos.did);
    } catch {
      continue;
    }
  }
  return undefined;
}
