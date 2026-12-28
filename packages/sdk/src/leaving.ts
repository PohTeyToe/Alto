// What still gets out of a page that goes (pagehide): a fetch with keepalive, as long as nothing is waited for before it.
// index.ts knows where a call goes and with which token, and sets `fetch`: backend.fetch goes this way on its own once the
// page goes.
// No export of the package.

/** The most one page may have on its way with keepalive, by the browsers' rule: 64 KB in all, a little less here for what else it sends. */
export const LEAVING_BYTES = 60_000;

export const leaving: {
  /** From pagehide on, until the page is shown again. */
  now: boolean;
  /**
   * Sends to the backend path `path` now, with the token the page has. Undefined when it can't for certain, and the call
   * then goes as any other: it has no token that is still good, never heard which build that host runs (asking for either
   * takes time the page hasn't got), or `body` is too large beside what is still on its way.
   */
  fetch?: (path: string, init: { method: string; headers: Headers; body?: string }) => Promise<Response> | undefined;
} = { now: false };

/** How many bytes `text` is, as it is sent. */
export const bytesOf = (text: string) => new TextEncoder().encode(text).length;

if (typeof window !== "undefined") {
  // Before every handler of the app's own: this module is loaded first.
  addEventListener("pagehide", () => void (leaving.now = true), true);
  addEventListener("pageshow", () => void (leaving.now = false), true);
}
