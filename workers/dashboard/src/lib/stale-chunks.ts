// A lazy chunk that failed every try (chunk-retry.ts). A page loaded before a deploy can ask for one by a hash the new
// deploy no longer has; the deploy keeps old chunks for a day (scripts/deploy-dashboard.mjs), so this is rare. The shell
// asks for it once more: gone (404) means another Alto is live, and the page reloads onto it, the URL holding the
// person's place; or, while an app is open (its unsaved work is the app's, not the shell's), a notice offers the reload.
// An error that names no chunk (WebKit's) asks the page instead: another build there means the same. A chunk that
// answers now is filed, and one the network didn't bring isn't; both show a notice, so nothing that was clicked fails
// without a word. A reload done in the last 10 minutes refuses another, so it can't loop.
import { isStaleChunk, onChunkFailed } from "./chunk-retry";

const KEY = "alto:stale-chunk-reload";
const WINDOW_MS = 10 * 60_000;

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

/**
 * Reloads, or with an app open (its unsaved work is the app's) or a reload just done, shows the notice instead; true
 * if it reloads.
 */
export function reloadOrNotice(): boolean {
  if (!document.querySelector("iframe.app-frame") && reloadOnce()) return true;
  showNotice();
  return false;
}

/**
 * `words` with a Reload button, once, at the bottom of the page. Styled only here, inline: it also shows when
 * stylesheet didn't load (shell-styles.ts). It looks like the shell's other notices.
 */
function showNotice(words = "Alto updated. Reload to get the new version.") {
  if (noticed) return;
  noticed = true;
  const box = document.createElement("div");
  box.style.cssText =
    "position:fixed;left:50%;bottom:calc(16px + env(safe-area-inset-bottom));transform:translateX(-50%);z-index:50;" +
    "display:flex;align-items:center;gap:8px;width:max-content;max-width:calc(100vw - 32px);padding:8px 8px 8px 14px;" +
    "border:1px solid var(--border, GrayText);border-radius:10px;background:var(--bg, Canvas);color:var(--fg, CanvasText);" +
    "font:13px -apple-system, system-ui, sans-serif;box-shadow:0 4px 16px rgb(0 0 0 / 0.12)";
  box.setAttribute("role", "status");
  const text = document.createElement("span");
  text.textContent = words;
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = "Reload";
  button.onclick = () => location.reload();
  box.append(text, button);
  document.body.append(box);
}

/** The build this page runs (the deployed commit in index.html, vite.config.ts), or "dev". */
const BUILD_META = /<meta name="alto-build" content="([^"]*)"/;
const thisBuild = () => document.querySelector<HTMLMetaElement>('meta[name="alto-build"]')?.content || "dev";

/**
 * Whether the chunk an error names (a URL, or Vite's path) is gone from this origin: true, false (it answers), or
 * undefined (no answer). An error that names none: whether the page now serves another build.
 */
async function chunkGone(error: unknown): Promise<boolean | undefined> {
  const message = error instanceof Error ? error.message : String(error);
  const named = /(?:https?:\/\/[^\s'"]+?|\/assets\/[^\s'"]+?)\.(?:js|css)\b/.exec(message)?.[0];
  try {
    if (!named) {
      const page = await fetch("/", { cache: "no-store" });
      if (!page.ok) return undefined;
      const live = BUILD_META.exec(await page.text())?.[1];
      return live === undefined ? undefined : live !== thisBuild();
    }
    const url = new URL(named, location.href);
    if (url.origin !== location.origin) return undefined;
    const res = await fetch(url, { method: "HEAD", cache: "no-store" });
    if (res.status === 404) return true;
    return res.ok ? false : undefined;
  } catch {
    return undefined;
  }
}

async function chunkFailed(error: unknown) {
  const gone = await chunkGone(error);
  if (gone) return void reloadOrNotice();
  if (gone === false) report(error instanceof Error ? `${error.name}: ${error.message}` : String(error));
  showNotice("Part of Alto didn't load. Reload to try again.");
}

/** Hears of each lazy import that failed every try; `fileError` files a chunk that is there but failed anyway. */
export function watchStaleChunks(fileError: (message: string) => void): void {
  report = fileError;
  onChunkFailed((error) => void chunkFailed(error));
  // Its rejection, when nothing caught it: said already.
  window.addEventListener("unhandledrejection", (e) => {
    if (isStaleChunk(e.reason)) e.preventDefault();
  });
}
