// What still gets out of a page that goes (pagehide): a fetch with keepalive, as long as nothing is waited for before it.
// index.ts knows where a call goes and with which token, and sets `fetch`: backend.fetch goes this way on its own once the
// page goes.
// No export of the package.

export const leaving: {
  /** From pagehide on, until the page is shown again. */
  now: boolean;
  /**
   * Sends to the backend path `path` now, with the token the page has. Where it can't for certain, `asEver` sends it as
   * any other call: it has no token that is still good, never heard which build that host runs (asking for either takes
   * time the page hasn't got), or `body` has no room beside what is still on its way (withKeepalive).
   */
  fetch?: (path: string, init: { method: string; headers: Headers; body?: string }, asEver: () => Promise<Response>) => Promise<Response>;
} = { now: false };

if (typeof window !== "undefined") {
  // Before every handler of the app's own: this module is loaded first.
  addEventListener("pagehide", () => void (leaving.now = true), true);
  addEventListener("pageshow", () => void (leaving.now = false), true);
}
