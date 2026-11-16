// OS-level app updates: the formats and the rules, with no DOM or network,
// so the dashboard, the sandbox worker and the tests share them.
//
// A signed app names its update manifest in its own web app manifest:
//   "appos": { "did": "did:web:…", "update": "https://…/updates.json" }
// The update manifest (as in Chrome's Isolated Web Apps):
//   { "versions": [ { "version": "1.1.0", "src": "https://…/app-1.1.0.swbn" } ] }
// `src` may be relative to the updates.json URL. appOS picks the highest
// version above the installed one. Where a file was fetched from says
// nothing about trust: the bundle still has to pass the sandbox's install
// checks (signature, the DID's keys, key pins, label, a higher version).
import { isPublicHost } from "./identity";
import { compareVersions, parseVersion } from "./manifest";

export interface UpdateEntry {
  version: string;
  /** Absolute https URL of the .swbn. */
  src: string;
  /**
   * Optional: SHA-512 of the inner .wbn, hex (what `appos publish` writes).
   * The cloud uses a copy it already holds when this matches.
   */
  hash?: string;
}

export class UpdateError extends Error {}

/** Most entries an update manifest may list. */
export const MAX_ENTRIES = 1000;
/** Size caps the fetch proxy enforces. */
export const MANIFEST_MAX_BYTES = 256 * 1024;
export const BUNDLE_MAX_BYTES = 32 * 1024 * 1024;

/**
 * Checks a URL appOS may fetch for an update: https on the default port,
 * no credentials, a public host (no IP addresses, localhost, .local or other
 * special-use names). Returns the URL, or an error message.
 */
export function checkUpdateUrl(raw: unknown): URL | string {
  if (typeof raw !== "string" || raw.length === 0) return "no URL";
  if (raw.length > 2048) return "URL is too long";
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return `not a URL: ${raw}`;
  }
  if (url.protocol !== "https:") return "only https URLs";
  if (url.username || url.password) return "no credentials in URLs";
  if (url.port !== "") return "https on port 443 only";
  if (!isPublicHost(url.hostname)) return `${url.hostname} is not a public host`;
  url.hash = "";
  return url;
}

/**
 * Parses an update manifest fetched from `base`. Entries with a version
 * that is not like 1.2.3, or a src that is not a public https URL, are
 * skipped; anything that is not `{ versions: [...] }` throws.
 */
export function parseUpdateManifest(json: unknown, base: string): UpdateEntry[] {
  const versions = (json as { versions?: unknown } | null)?.versions;
  if (!json || typeof json !== "object" || Array.isArray(json) || !Array.isArray(versions)) {
    throw new UpdateError('The update manifest is not { "versions": [...] }.');
  }
  if (versions.length > MAX_ENTRIES) throw new UpdateError(`The update manifest lists over ${MAX_ENTRIES} versions.`);
  const out: UpdateEntry[] = [];
  for (const entry of versions as unknown[]) {
    const e = entry as { version?: unknown; src?: unknown; hash?: unknown } | null;
    if (!e || typeof e !== "object" || typeof e.version !== "string" || !parseVersion(e.version)) continue;
    if (typeof e.src !== "string") continue;
    let resolved: string;
    try {
      resolved = new URL(e.src, base).href;
    } catch {
      continue;
    }
    const url = checkUpdateUrl(resolved);
    if (typeof url === "string") continue;
    out.push({
      version: e.version,
      src: url.href,
      ...(typeof e.hash === "string" && /^[0-9a-f]{128}$/.test(e.hash) ? { hash: e.hash } : {}),
    });
  }
  return out;
}

/** -1, 0 or 1; versions that don't parse count as 0. */
export function compareVersionStrings(a: string, b: string): number {
  return compareVersions(parseVersion(a) ?? [0], parseVersion(b) ?? [0]);
}

/** The highest entry above `current`, if any. Ties keep the first listed. */
export function pickUpdate(entries: UpdateEntry[], current: string | undefined): UpdateEntry | undefined {
  let best: UpdateEntry | undefined;
  for (const e of entries) {
    if (compareVersionStrings(e.version, current ?? "0") <= 0) continue;
    if (!best || compareVersionStrings(e.version, best.version) > 0) best = e;
  }
  return best;
}

/** Per-app update setting. */
export type UpdateMode = "auto" | "ask" | "off";
export const UPDATE_MODES: UpdateMode[] = ["auto", "ask", "off"];
