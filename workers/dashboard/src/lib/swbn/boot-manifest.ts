// Minimal manifest parser for sandbox boot verification (did, version, build, minimumBuild).
// Kept separate from manifest.ts so boot.html doesn't bundle dashboard/server/permission schema parsers.
import { minimumBuildError, parseBuild } from "./release.ts";
import { pathOfUrl, readWbn, wbnText } from "./wbn.ts";
import { platformFields } from "./platform-key.ts";

export interface BootManifestInfo {
  /** alto.did; non-strings are stringified so they never match a DID. */
  did?: string;
  /** "version", if present (validated by verify.ts, see release.ts). */
  version?: string;
  /** alto.build, if present and a positive integer. */
  build?: number;
  /** alto.minimumBuild, if present and valid (release.ts minimumBuildError): the lowest build that may replace this one. */
  minimumBuild?: number;
  /** Why alto.build or alto.minimumBuild was refused, when present but malformed. */
  buildError?: string;
}

/**
 * `html` without what a browser never reads as the page's own elements: comments, <script> and <style> text (a
 * markup example in a text/plain script), and <template> contents, templates nested in templates included. What the
 * page's <link rel="manifest"> and <title> are looked up in.
 *
 * It ends at its last `>`, as no tag is whole after it, and so does the page it reads. That bounds the time: the page is the
 * app's, and may be made to be slow to search. A pattern that runs to a tag's `>` (`[^>]*>`, here and in what looks in
 * this) reads to the end at every `<link` or `<template` with none ahead (468 KB of them held a host up for 15 s); with one
 * always ahead, it takes all it has read, so each part is read once. The page's last one may be in what is left out here
 * (a comment at its end), so what is left is cut again.
 */
export function liveHtml(page: string): string {
  const toLastTag = (text: string) => text.slice(0, text.lastIndexOf(">") + 1);
  const html = toLastTag(page);
  let live = "";
  let depth = 0;
  let at = 0;
  for (const m of html.matchAll(/<!--[\s\S]*?(?:-->|$)|<(script|style)(?=[\s/>])[\s\S]*?(?:<\/\1\s*>|$)|<(\/?)template(?=[\s/>])[^>]*>/gi)) {
    if (!depth) live += html.slice(at, m.index);
    at = m.index + m[0].length;
    if (m[2] !== undefined) depth = m[2] ? Math.max(0, depth - 1) : depth + 1;
  }
  return toLastTag(depth ? live : live + html.slice(at));
}

/**
 * The words of the page's own `<title>`: the first with nothing but words in it. Tag by tag, not in one pattern: that would
 * read to the same `>` again from every `<title` before it (468 KB took 16 s).
 */
export function pageTitle(page: string): string | undefined {
  const html = liveHtml(page);
  const words = /([^<]*)<\/title>/iy;
  for (const tag of html.matchAll(/<title[^>]*>/gi)) {
    words.lastIndex = tag.index + tag[0].length;
    const found = words.exec(html);
    if (found) return found[1];
  }
  return undefined;
}

/**
 * Where an app's manifest is, as the web finds it: the first `<link rel="manifest" href>` of its primary document.
 * undefined when the page links none.
 */
export function manifestPath(html: string, primary: string): string | undefined {
  // An attribute is its own name, not the end of data-href.
  for (const tag of liveHtml(html).match(/<link\b[^>]*>/gi) ?? []) {
    const rel = /\srel\s*=\s*["']?([^"'>]+)/i.exec(tag)?.[1] ?? "";
    const href = /\shref\s*=\s*["']?([^"'\s>]+)/i.exec(tag)?.[1];
    if (href && rel.toLowerCase().split(/\s+/).includes("manifest")) return pathOfUrl(href.replace(/&amp;/g, "&"), primary);
  }
  return undefined;
}

/**
 * Where an app's manifest may be, in order: the page's link (manifestPath), then /manifest.webmanifest and
 * /manifest.json. Only for builds already installed that link none (Board 0.0.429 and before, and the did:key Board):
 * new builds are signed and minted only with the link (packages/cli/dev/commands.mjs, workers/cloud/mint-core.ts). Remove the two
 * fallbacks on Jan 12, 2027 (AUI-843), with store-uploads.ts UNLISTED.
 */
export function manifestPaths(html: string, primary: string): string[] {
  const linked = manifestPath(html, primary);
  return [...(linked ? [linked] : []), "/manifest.webmanifest", "/manifest.json"];
}

/** A manifest as JSON: what findManifest answers, each caller reading the fields it needs. */
export type ManifestJson = Record<string, unknown> & { alto?: unknown; appos?: unknown; version?: unknown };

/**
 * The app's manifest, found as the web finds it: through its primary document's link, then at the usual paths
 * (manifestPaths). The first of those files that is a JSON object, and its path; undefined if none is.
 */
export function findManifestAt(read: (path: string) => string | undefined, primary: string): { path: string; manifest: ManifestJson } | undefined {
  const html = read(primary) ?? read("/index.html") ?? "";
  for (const path of manifestPaths(html, primary)) {
    const json = read(path);
    if (json === undefined) continue;
    try {
      const m: unknown = JSON.parse(json);
      if (m && typeof m === "object" && !Array.isArray(m)) return { path, manifest: m as ManifestJson };
    } catch {
      // Not JSON: the next path.
    }
  }
  return undefined;
}

/** findManifestAt's manifest. */
function findManifest(read: (path: string) => string | undefined, primary: string): ManifestJson | undefined {
  return findManifestAt(read, primary)?.manifest;
}

/** findManifest over reads that wait (a range-loaded bundle's files): each file it asks for is read once, then it looks again. */
export async function findManifestAsync(read: (path: string) => Promise<string | undefined>, primary: string): Promise<ManifestJson | undefined> {
  const got = new Map<string, string | undefined>();
  for (;;) {
    const wanted = new Set<string>();
    const found = findManifest((path) => (got.has(path) ? got.get(path) : void wanted.add(path)), primary);
    if (!wanted.size) return found;
    await Promise.all([...wanted].map(async (path) => got.set(path, await read(path))));
  }
}

/** The identity and release fields the sandbox checks on boot. */
export function bootManifestInfo(m: ManifestJson | undefined): BootManifestInfo {
  const out: BootManifestInfo = {};
  if (!m) return out;
  const fields = platformFields(m);
  if (fields && "did" in fields) out.did = typeof fields.did === "string" ? fields.did : JSON.stringify(fields.did);
  if (m.version !== undefined) out.version = typeof m.version === "string" ? m.version : JSON.stringify(m.version);
  if (fields && "build" in fields) {
    const build = parseBuild(fields.build);
    if (build === undefined) out.buildError = "alto.build must be a whole number from 1 to 2147483647.";
    else out.build = build;
  }
  if (fields && "minimumBuild" in fields && !out.buildError) {
    const problem = minimumBuildError(fields.minimumBuild, out.build);
    if (problem) out.buildError = problem;
    else out.minimumBuild = fields.minimumBuild as number;
  }
  return out;
}

/** findManifest over a .wbn's files (those answered 200), from its primary URL; `read`: the .wbn already read. */
export function findWbnManifest(wbn: Uint8Array, read = readWbn(wbn)): ManifestJson | undefined {
  return findManifest(wbnText(read), read.primary ?? "/");
}

/** Reads the boot-relevant manifest fields from a .wbn buffer. */
export function readBootManifest(wbn: Uint8Array): BootManifestInfo {
  return bootManifestInfo(findWbnManifest(wbn));
}
