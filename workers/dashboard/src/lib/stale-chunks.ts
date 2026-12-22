// A lazy import that failed every try (chunk-retry.ts). Most are the shell's own background work, which nobody waits for:
// they fail without a word, and only one whose file is there is filed. Whoever loads something a person waits for says
// so: LazyPart (components/ErrorBoundary.tsx) for a part of the page, waited() for what a click loads, and the person is
// offered a reload. The page never reloads by itself here: someone may be typing or drawing in it. (A page that never
// drew loads itself again: entry-retry.ts.)
import { isStaleChunk, onChunkFailed } from "./chunk-retry";

/** What a person reads when a part of Alto they asked for didn't load. */
export const CHUNK_FAILED = "Part of Alto didn't load. Reload to try again.";

let noticed = false;

/**
 * CHUNK_FAILED with a Reload button, once, at the bottom of the page. Styled only here, inline: it also shows when the
 * stylesheet didn't load (shell-styles.ts). It looks like the shell's other notices.
 */
export function offerReload() {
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
  text.textContent = CHUNK_FAILED;
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = "Reload";
  button.onclick = () => location.reload();
  box.append(text, button);
  document.body.append(box);
}

/** An import a person waits for (their click began it), where nothing else tells them it failed. */
export function waited<T>(load: Promise<T>): Promise<T> {
  load.catch((error: unknown) => isStaleChunk(error) && offerReload());
  return load;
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

/** Files a lazy import that failed every try though its file is there; one that's gone or offline isn't. */
export function watchStaleChunks(fileError: (message: string) => void): void {
  onChunkFailed(async (error) => {
    if ((await chunkGone(error)) === false) fileError(error instanceof Error ? `${error.name}: ${error.message}` : String(error));
  });
  // Its rejection, when nothing caught it: filed above.
  window.addEventListener("unhandledrejection", (e) => {
    if (isStaleChunk(e.reason)) e.preventDefault();
  });
}
