declare global {
  interface Window {
    /** Set while the page is about to load itself again because one of its files wasn't there (ENTRY_RETRY). */
    altoRetrying?: boolean;
  }
}

/** The tries' pauses, in ms: 15.5 s in all. */
const PAUSES = [500, 1000, 2000, 4000, 8000];

// Inlined first in both pages (index.html, explore/index.html); csp.ts permits its exact hash. For some seconds after a
// deploy, and after a rollback, some of Cloudflare's machines still run the other version: one answers the page and
// another, which doesn't have its files, answers 404 for its script or stylesheet. The page would stay blank, so it
// loads itself again after a pause: from either version, a page whose files are there. Only what the page's HTML names,
// until the page has loaded: a lazy chunk is asked for again on its own (src/lib/chunk-retry.ts). Tries over a minute
// old don't count. Without sessionStorage nothing counts the tries, so there are none.
export const ENTRY_RETRY = `{
  const KEY = "alto:entry-retry", PAUSES = ${JSON.stringify(PAUSES)};
  const say = (text) => {
    const show = () => { const root = document.getElementById("root"); if (root && !root.childElementCount) root.textContent = text; };
    if (document.readyState === "loading") addEventListener("DOMContentLoaded", show, { once: true });
    else show();
  };
  const failed = ({ target: t }) => {
    if (window.altoRetrying || !(t instanceof HTMLScriptElement ? t.type === "module" : t instanceof HTMLLinkElement && t.rel === "stylesheet")) return;
    if (!new URL(t.src || t.href, location.href).pathname.includes("/assets/")) return;
    let tries = PAUSES.length;
    try {
      const last = JSON.parse(sessionStorage.getItem(KEY) || "{}");
      tries = Date.now() - last.at < 60000 ? last.tries : 0;
      sessionStorage.setItem(KEY, JSON.stringify({ tries: tries + 1, at: Date.now() }));
    } catch {}
    if (tries >= PAUSES.length) return say("Alto couldn't load. Reload in a moment.");
    window.altoRetrying = true;
    if (tries) say("Loading Alto…");
    setTimeout(() => location.reload(), PAUSES[tries]);
  };
  addEventListener("error", failed, true);
  addEventListener("load", () => removeEventListener("error", failed, true), { once: true });
}`;
