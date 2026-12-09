// Syntax highlighting for the source pane: Shiki with only the languages examples use, loaded on first use. Both
// themes are in the HTML as CSS variables; styles.css picks one by the page's scheme.
import type { HighlighterCore } from "shiki/core";

const LANGS: Record<string, string> = {
  ts: "typescript",
  tsx: "tsx",
  html: "html",
  css: "css",
  json: "json",
  webmanifest: "json",
  md: "markdown",
};

let highlighter: Promise<HighlighterCore> | undefined;

function load(): Promise<HighlighterCore> {
  highlighter ??= (async () => {
    const [{ createHighlighterCore }, { createJavaScriptRegexEngine }] = await Promise.all([
      import("shiki/core"),
      import("shiki/engine/javascript"),
    ]);
    return createHighlighterCore({
      engine: createJavaScriptRegexEngine(),
      themes: [import("shiki/themes/github-light-default.mjs"), import("shiki/themes/github-dark-default.mjs")],
      langs: [
        import("shiki/langs/typescript.mjs"),
        import("shiki/langs/tsx.mjs"),
        import("shiki/langs/html.mjs"),
        import("shiki/langs/css.mjs"),
        import("shiki/langs/json.mjs"),
        import("shiki/langs/markdown.mjs"),
      ],
    });
  })();
  return highlighter;
}

export function langOf(path: string): string {
  return LANGS[path.slice(path.lastIndexOf(".") + 1)] ?? "text";
}

/** The file as HTML: a <pre class="shiki"> whose spans carry --shiki-light and --shiki-dark colors. */
export async function highlight(code: string, path: string): Promise<string> {
  const h = await load();
  return h.codeToHtml(code, {
    lang: langOf(path),
    themes: { light: "github-light-default", dark: "github-dark-default" },
    defaultColor: false,
  });
}
