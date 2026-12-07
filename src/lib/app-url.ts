// An open file's URL in the shell: /apps/<file id>, then the page its app is on, so the address bar shows that page
// (Bakeoff's run 3: /apps/<id>/runs/3) and a copied link, a reload or back and forward land on it (docs/backend.md,
// "Your page's URL"). The app's root is the file's own URL, /apps/<id>, which also means "the file, on whatever page it
// shows". The query is the app's, except `side`, the shell's own (src/lib/windows.ts). Pure.
//
// The path comes from the app's page (appos:location) or from a URL anyone can write, so both ways it is checked here:
// a path on the app's own origin, parsed and percent-encoded, and short enough.

/** The longest app path the shell's URL carries; a longer one leaves the URL naming the file alone. */
export const MAX_APP_PATH = 2048;

const BASE = "https://app.invalid";
/** The sandbox's own paths (sandbox/src/config.ts, RESERVED_PREFIX): never an app's page. */
const RESERVED = "/__appos/";

/**
 * A path on the app's own origin ("/a?b#c"), normalized as a browser would ("/a/../b" is "/b", spaces encoded), or
 * undefined: not a string, not a path ("//host", "/\host", a URL, javascript:), the sandbox's own, or too long.
 * appOS's own launch fragments (#appos-data, #appos-actor with a link's key) are dropped, never shown.
 */
export function cleanAppPath(raw: unknown): string | undefined {
  if (typeof raw !== "string" || !raw.startsWith("/") || raw.length > MAX_APP_PATH) return undefined;
  let url: URL;
  try {
    url = new URL(raw, BASE);
  } catch {
    return undefined;
  }
  if (url.origin !== BASE || url.pathname.startsWith(RESERVED)) return undefined;
  const path = url.pathname + url.search + (url.hash.startsWith("#appos-") ? "" : url.hash);
  return path.length <= MAX_APP_PATH ? path : undefined;
}

/** `search` with the shell's param `name` set to `value` (undefined: dropped), every other param kept as it was. */
export function withParam(search: string, name: string, value: string | undefined): string {
  const kept = search
    .replace(/^\?/, "")
    .split("&")
    .filter((p) => p && p.split("=")[0] !== name);
  if (value !== undefined) kept.push(`${name}=${encodeURIComponent(value)}`);
  return kept.length ? `?${kept.join("&")}` : "";
}

/** The shell's URL for file `id` on the app's page `path` (a cleaned one), with the shell's `side` param if open. */
export function appUrl(id: string, path: string, side?: string): string {
  const url = new URL(path, BASE);
  return `/apps/${id}${url.pathname === "/" ? "" : url.pathname}${withParam(url.search, "side", side)}${url.hash}`;
}

/**
 * The app's page a shell URL names (cleaned), or undefined: /apps/<id> alone (the file, on whatever page it shows),
 * not an open file's URL, or a path that doesn't pass cleanAppPath.
 */
export function appPathIn(pathname: string, search: string, hash: string): string | undefined {
  const m = /^\/apps\/[^/]+(\/.*)?$/.exec(pathname);
  if (!m) return undefined;
  const rest = withParam(search, "side", undefined);
  if (!m[1] && !rest && !hash) return undefined;
  return cleanAppPath(`${m[1] ?? "/"}${rest}${hash}`);
}
