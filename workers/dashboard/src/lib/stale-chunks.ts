// A page loaded before a deploy can ask for a lazy chunk by a hash the new deploy no longer has. The deploy keeps old
// chunks for a day (scripts/deploy-dashboard.mjs), so this is rare. When a chunk fails to load, the shell asks for it
// once more: gone (404, or the page's HTML in its place) means a newer appOS is live, and the page reloads onto it, the
// URL holding the person's place; or, while an app is open (its unsaved work is the app's, not the shell's), a notice
// offers the reload. A chunk that answers is a real error, filed as one; a request that fails is the network, and
// nothing is filed or reloaded. A reload done in the last 10 minutes refuses another, so it can't loop.

const KEY = "appos:stale-chunk-reload";
const WINDOW_MS = 10 * 60_000;

/** A failed dynamic import or module preload, in Chromium's, WebKit's or Firefox's words, or Vite's. */
export function isStaleChunk(error: unknown): boolean {
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS/i.test(message);
}

let report: (message: string) => void = () => {};
let noticed = false;

/** Reloads unless the page reloaded for this in the last 10 minutes; true if it does. */
function reloadOnce(): boolean {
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

/** "appOS updated." with a Reload button, once, at the bottom of the page. */
function showNotice() {
  if (noticed) return;
  noticed = true;
  const box = document.createElement("div");
  box.className = "update-notice";
  box.setAttribute("role", "status");
  const text = document.createElement("span");
  text.textContent = "appOS updated. Reload to get the new version.";
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = "Reload";
  button.onclick = () => location.reload();
  box.append(text, button);
  document.body.append(box);
}

/** Whether the chunk an error names is gone from this origin: true, false (it answers), or undefined (no answer). */
async function chunkGone(error: unknown): Promise<boolean | undefined> {
  const message = error instanceof Error ? error.message : String(error);
  const url = /https?:\/\/[^\s'"]+?\.(?:js|css)\b/.exec(message)?.[0];
  if (!url || new URL(url).origin !== location.origin) return undefined;
  try {
    const res = await fetch(url, { method: "HEAD", cache: "no-store" });
    if (res.status === 404 || (res.ok && (res.headers.get("content-type") ?? "").includes("text/html"))) return true;
    return res.ok ? false : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Takes a chunk that failed to load: true when `error` is one (the caller then neither shows nor files it as its own);
 * what follows is decided once the chunk is asked for again.
 */
export function handleStaleChunk(error: unknown): boolean {
  if (!isStaleChunk(error)) return false;
  void chunkGone(error).then((gone) => {
    if (gone === undefined) return;
    if (!gone) return report(error instanceof Error ? `${error.name}: ${error.message}` : String(error));
    if (document.querySelector("iframe.app-frame") || !reloadOnce()) showNotice();
  });
  return true;
}

/** A dynamic import's rejection that nothing caught; `fileError` files a chunk that is there but failed anyway. */
export function watchStaleChunks(fileError: (message: string) => void): void {
  report = fileError;
  window.addEventListener("unhandledrejection", (e) => {
    if (handleStaleChunk(e.reason)) e.preventDefault();
  });
}
