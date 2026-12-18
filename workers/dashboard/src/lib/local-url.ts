// Local pages: a web page served on this computer (a dev server at http://localhost:5173, say), opened as a tab of its
// own from the header's plus (NewApp.tsx). It is a plain web page, not an app: its frame (pages/LocalPane.tsx) is
// sandboxed, gets no Alto bridge, no grants and no tokens, and its bar says it is a local page.
//
// Only localhost and 127.0.0.1, over http or https. [::1] is left out: a Content-Security-Policy can't name an IPv6
// address (csp.ts frame-src), so its frame could never load.

const KEY = "appos:local-urls"; // stored under its name from before the Alto rename, so it stays
const MAX_KEPT = 32;

/**
 * The page `value` names, as a full URL, or why it can't open: "5173" and "localhost:5173" mean http://localhost:5173/.
 * The shell's own origin is refused: its page in a frame of its own would be the shell, with the shell's storage.
 */
export function localUrl(value: string): { url: string } | { error: string } {
  let v = value.trim();
  if (/^\d{1,5}(\/|$)/.test(v)) v = `localhost:${v}`;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(v)) v = `http://${v}`;
  let u: URL;
  try {
    u = new URL(v);
  } catch {
    return { error: "That isn't a URL. Try http://localhost:5173." };
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return { error: "Only http and https pages open here." };
  if (u.hostname !== "localhost" && u.hostname !== "127.0.0.1") return { error: "Only pages on this computer open here: localhost or 127.0.0.1." };
  if (u.username || u.password) return { error: "A local URL can't carry a user name or password." };
  if (u.origin === globalThis.location?.origin) return { error: "That is this page's own address." };
  return { url: u.href };
}

/** The local pages opened from the plus on this browser: one a link names that isn't among them asks before it loads. */
function kept(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? "[]") as unknown;
    return Array.isArray(list) ? list.filter((u): u is string => typeof u === "string") : [];
  } catch {
    return [];
  }
}

export function isKeptLocalUrl(url: string): boolean {
  return kept().includes(url);
}

export function keepLocalUrl(url: string) {
  try {
    localStorage.setItem(KEY, JSON.stringify([url, ...kept().filter((u) => u !== url)].slice(0, MAX_KEPT)));
  } catch {
    // Not kept: a reload asks once more before it loads.
  }
}
