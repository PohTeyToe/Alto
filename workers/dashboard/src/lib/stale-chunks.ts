// A page loaded before a deploy can ask for a lazy chunk by a hash the new deploy no longer has. The deploy keeps old
// chunks for a while (scripts/deploy-dashboard.mjs), so this is rare: when it happens anyway, the page reloads once onto
// the new build. The URL holds the person's place. A reload done in the last 10 minutes refuses another, so a chunk that
// is really missing shows its error instead of reloading forever.

const KEY = "appos:stale-chunk-reload";
const WINDOW_MS = 10 * 60_000;

/** A failed dynamic import or module preload, in Chromium's, WebKit's or Firefox's words, or Vite's. */
export function isStaleChunk(error: unknown): boolean {
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS/i.test(message);
}

/** Reloads the page unless it reloaded for this in the last 10 minutes; true if it reloads. */
export function reloadForStaleChunk(): boolean {
  try {
    const last = Number(sessionStorage.getItem(KEY));
    if (last && Date.now() - last < WINDOW_MS) return false;
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch {
    return false;
  }
  location.reload();
  return true;
}

/** Vite's preload failure and a dynamic import's rejection nothing caught both reload once. */
export function watchStaleChunks(): void {
  window.addEventListener("vite:preloadError", (e) => {
    if (reloadForStaleChunk()) e.preventDefault();
  });
  window.addEventListener("unhandledrejection", (e) => {
    if (isStaleChunk(e.reason) && reloadForStaleChunk()) e.preventDefault();
  });
}
