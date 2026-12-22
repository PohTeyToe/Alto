// A lazy import that failed every try (chunk-retry.ts). Each says which kind it is. Someone waits for it: LazyPart
// (components/ErrorBoundary.tsx) for a part of the page, waited() for what a click or an app loads, and the person is
// offered a reload; or its caller shows the error where the person looks. Nobody waits for it: background(), or a catch
// of its own, and it fails without a word. One that nobody caught is a caller that was missed, and is filed.
// The page never reloads by itself here: someone may be typing or drawing in it. (A page that never drew loads itself
// again: entry-retry.ts.)
import { isStaleChunk, onChunkFailed } from "./chunk-retry";

/** What a person reads when a part of Alto they asked for didn't load. */
export const CHUNK_FAILED = "Part of Alto didn't load. Reload to try again.";

/** The words shown now: each notice once, however often it is asked for. */
const shown = new Set<string>();
let stack: HTMLElement | undefined;

/**
 * A notice of the shell's own at the bottom of the page: `words` and a button (Reload, unless `action` says another),
 * until it is pressed. Several stand above each other. Styled only here, inline: it also shows when the stylesheet
 * didn't load (shell-styles.ts). It looks like the shell's other notices.
 */
export function notice(words = CHUNK_FAILED, action = { label: "Reload", run: () => location.reload() }) {
  if (shown.has(words)) return;
  shown.add(words);
  if (!stack?.isConnected) {
    stack = document.createElement("div");
    stack.style.cssText =
      "position:fixed;left:50%;bottom:calc(16px + env(safe-area-inset-bottom));transform:translateX(-50%);z-index:50;" +
      "display:flex;flex-direction:column;align-items:center;gap:8px;width:max-content;max-width:calc(100vw - 32px)";
    document.body.append(stack);
  }
  const box = document.createElement("div");
  box.style.cssText =
    "display:flex;align-items:center;gap:8px;padding:8px 8px 8px 14px;" +
    "border:1px solid var(--border, GrayText);border-radius:10px;background:var(--bg, Canvas);color:var(--fg, CanvasText);" +
    "font:13px -apple-system, system-ui, sans-serif;box-shadow:0 4px 16px rgb(0 0 0 / 0.12)";
  box.setAttribute("role", "status");
  const text = document.createElement("span");
  text.textContent = words;
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = action.label;
  button.onclick = () => {
    box.remove();
    shown.delete(words);
    action.run();
  };
  box.append(text, button);
  stack.append(box);
}

/** The failures waited() told the person of. */
const said = new WeakSet<object>();

/** An import a person waits for, or work that makes one, where nothing else tells them it failed. */
export function waited<T>(load: Promise<T>): Promise<T> {
  load.catch((error: unknown) => {
    if (!isStaleChunk(error)) return;
    if (error instanceof Error) said.add(error);
    notice();
  });
  return load;
}

/** Work of the shell's own that makes an import: one that doesn't load ends it, and it is done again another time. */
export function background(work: Promise<unknown>): Promise<void> {
  return work.then(
    () => {},
    (error: unknown) => {
      if (!isStaleChunk(error)) throw error;
    },
  );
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

/** The built file a failed import names, for a report: its name alone, never the error's own words. WebKit names none. */
const fileOf = (error: unknown) => /\/assets\/([\w.-]+\.(?:js|css))\b/.exec(error instanceof Error ? error.message : String(error))?.[1] ?? "a file the browser doesn't name";

/** Files a lazy import that failed every try though its file is there, and any whose failure nobody caught. */
export function watchStaleChunks(fileError: (message: string) => void): void {
  onChunkFailed(async (error) => {
    if ((await chunkGone(error)) === false) fileError(`A lazy import failed though its file is there: ${fileOf(error)}`);
  });
  window.addEventListener("unhandledrejection", (e) => {
    if (!isStaleChunk(e.reason)) return;
    e.preventDefault();
    if (!said.has(e.reason)) fileError(`A lazy import failed and its caller neither says so nor marks it background: ${fileOf(e.reason)}`);
  });
}
