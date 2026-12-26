// A file's code, in GitHub's colors and wrapped where its place ends. Shiki reads it with GitHub's grammars and themes;
// each grammar is a chunk of the bundle, loaded the first time a file needs it. A build's file can be a megabyte on one
// line, so it is colored as far as the person has scrolled, a little at a time, and only what is near has its colors in
// the page. The rest is plain.
import { memo, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createHighlighterCore, type GrammarState, type HighlighterCore, type LanguageInput } from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";

const GRAMMARS = {
  bash: () => import("shiki/langs/bash.mjs"),
  css: () => import("shiki/langs/css.mjs"),
  glsl: () => import("shiki/langs/glsl.mjs"),
  html: () => import("shiki/langs/html.mjs"),
  javascript: () => import("shiki/langs/javascript.mjs"),
  json: () => import("shiki/langs/json.mjs"),
  jsx: () => import("shiki/langs/jsx.mjs"),
  markdown: () => import("shiki/langs/markdown.mjs"),
  python: () => import("shiki/langs/python.mjs"),
  scss: () => import("shiki/langs/scss.mjs"),
  sql: () => import("shiki/langs/sql.mjs"),
  toml: () => import("shiki/langs/toml.mjs"),
  tsx: () => import("shiki/langs/tsx.mjs"),
  typescript: () => import("shiki/langs/typescript.mjs"),
  wgsl: () => import("shiki/langs/wgsl.mjs"),
  xml: () => import("shiki/langs/xml.mjs"),
  yaml: () => import("shiki/langs/yaml.mjs"),
} satisfies Record<string, LanguageInput>;
type Language = keyof typeof GRAMMARS;

const EXTENSIONS: Record<string, Language> = {
  sh: "bash",
  css: "css",
  glsl: "glsl", frag: "glsl", vert: "glsl",
  html: "html", htm: "html",
  js: "javascript", mjs: "javascript", cjs: "javascript",
  json: "json", jsonc: "json", map: "json", webmanifest: "json",
  jsx: "jsx",
  md: "markdown", markdown: "markdown",
  py: "python",
  scss: "scss",
  sql: "sql",
  toml: "toml",
  tsx: "tsx",
  ts: "typescript", mts: "typescript", cts: "typescript",
  wgsl: "wgsl",
  xml: "xml", svg: "xml",
  yml: "yaml", yaml: "yaml",
};
/** By its name, else by how it starts; undefined for words such as a license's. */
const languageOf = (path: string, text: string): Language | undefined => EXTENSIONS[path.split(".").at(-1)!.toLowerCase()] ?? (/^\s*[[{]\s*["{[\]}]/.test(text) ? "json" : /^\s*<[!?a-z]/i.test(text) ? "html" : undefined);

const LIGHT = "github-light-default";
const DARK = "github-dark-default";
let shiki: Promise<HighlighterCore> | undefined;

/** About how much is read at once, and how long each turn of it may hold the page up. */
const READ = 4_000;
const TURN_MS = 10;

/** What reads a file from its start on: where each color starts, as far as it has come (`at`). */
interface Reader {
  at: number;
  starts: number[];
  colors: string[];
  read: () => void;
}

async function readerOf(text: string, language: Language, theme: string): Promise<Reader> {
  shiki ??= createHighlighterCore({
    themes: [import("shiki/themes/github-light-default.mjs"), import("shiki/themes/github-dark-default.mjs")],
    langs: [],
    // Forgiving: a pattern the engine can't run colors nothing, where it would otherwise throw. An app's page runs no WebAssembly.
    engine: createJavaScriptRegexEngine({ forgiving: true }),
  });
  const core = await shiki;
  await core.loadLanguage(GRAMMARS[language]);
  const ink = core.getTheme(theme).fg.toLowerCase();
  let state: GrammarState | undefined;
  const colorsOf = (part: string) => core.codeToTokens(part, { lang: language, theme, grammarState: state });
  /** What comes next: whole lines, else as much of a long one as ends outside a string or a comment, which end with a line. */
  const next = () => {
    const most = reader.at + READ;
    const line = most >= text.length ? text.length : text.lastIndexOf("\n", most);
    if (line >= reader.at) return { end: Math.min(line + 1, text.length), said: colorsOf(text.slice(reader.at, line)) };
    const newline = text.indexOf("\n", most);
    let end = Math.min(most, text.length);
    for (let tries = 0; ; tries++) {
      const cut = Math.max(...[";", "}", ",", ">"].map((c) => text.lastIndexOf(c, end - 1))) + 1;
      if (cut <= reader.at || tries === 6) break;
      const said = colorsOf(text.slice(reader.at, cut));
      if (said.tokens.at(-1)?.at(-1)?.color?.toLowerCase() === ink) return { end: cut, said };
      end = cut - 1;
    }
    end = newline < 0 ? Math.min(most, text.length) : Math.min(most, newline);
    return { end, said: colorsOf(text.slice(reader.at, end)) };
  };
  const reader: Reader = {
    at: 0,
    starts: [],
    colors: [],
    read() {
      const { end, said } = next();
      for (const { offset, color = ink } of said.tokens.flat()) {
        if (color === reader.colors.at(-1)) continue;
        reader.starts.push(reader.at + offset);
        reader.colors.push(color);
      }
      state = said.grammarState;
      reader.at = end;
    },
  };
  return reader;
}

/** The first color at or after `at`. */
function firstFrom(starts: number[], at: number) {
  let [low, high] = [0, starts.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (starts[middle]! < at) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** A part of the file, in one run with the ones around it. `reader`: once it has come past it, while it is near. */
const Piece = memo(function Piece({ text, from, reader, watch }: { text: string; from: number; reader: Reader | undefined; watch: (node: Element) => () => void }) {
  const node = useRef<HTMLSpanElement>(null);
  useEffect(() => watch(node.current!), [watch]);
  const spans = [];
  if (reader) {
    const { starts, colors } = reader;
    for (let i = Math.max(0, firstFrom(starts, from + 1) - 1), at = from; at < from + text.length; i++) {
      const end = Math.min(starts[i + 1] ?? Infinity, from + text.length);
      spans.push(
        <span key={at} style={{ color: colors[i] }}>
          {text.slice(at - from, end - from)}
        </span>,
      );
      at = end;
    }
  }
  return <span ref={node}>{reader ? spans : text}</span>;
});

const scheme = matchMedia("(prefers-color-scheme: dark)");
const onScheme = (heard: () => void) => (scheme.addEventListener("change", heard), () => scheme.removeEventListener("change", heard));

const PIECE = 4_000;
function piecesOf(text: string) {
  const pieces = [];
  for (let from = 0; from < text.length; ) {
    let end = Math.min(from + PIECE, text.length);
    // Not between the two halves of one character.
    if (/[\uDC00-\uDFFF]/.test(text[end] ?? "")) end++;
    pieces.push({ from, text: text.slice(from, end) });
    from = end;
  }
  return pieces;
}

export function FileCode({ text, path }: { text: string; path: string }) {
  const dark = useSyncExternalStore(onScheme, () => scheme.matches);
  const pre = useRef<HTMLPreElement>(null);
  const pieces = useMemo(() => piecesOf(text), [text]);
  /** The pieces in sight or close to it, by their place among them. */
  const [near, setNear] = useState<ReadonlySet<number>>(() => new Set([0, 1]));
  const watch = useMemo(() => {
    let sight: IntersectionObserver | undefined;
    return (node: Element) => {
      sight ??= new IntersectionObserver(
        (changes) =>
          setNear((was) => {
            const now = new Set(was);
            for (const { target, isIntersecting } of changes) {
              const at = [...target.parentElement!.children].indexOf(target);
              if (isIntersecting) now.add(at);
              else now.delete(at);
            }
            return now;
          }),
        { root: pre.current, rootMargin: "800px 0px" },
      );
      sight.observe(node);
      return () => sight!.unobserve(node);
    };
  }, []);
  const [colored, setColored] = useState<{ reader: Reader; at: number }>();
  useEffect(() => {
    const language = languageOf(path, text);
    let gone = false;
    // Without its grammar it stays plain.
    if (language) readerOf(text, language, dark ? DARK : LIGHT).then((reader) => !gone && setColored({ reader, at: 0 }), () => {});
    return () => void (gone = true);
  }, [text, path, dark]);
  const reader = colored?.reader;
  const last = pieces[Math.min(Math.max(0, ...near), pieces.length - 1)];
  const until = last ? last.from + last.text.length : 0;
  useEffect(() => {
    if (!reader || reader.at >= until) return;
    let soon = 0;
    const turn = () => {
      const start = performance.now();
      while (reader.at < until && performance.now() - start < TURN_MS) reader.read();
      setColored({ reader, at: reader.at });
      if (reader.at < until) soon = window.setTimeout(turn);
    };
    soon = window.setTimeout(turn);
    return () => clearTimeout(soon);
  }, [reader, until]);
  return (
    <div className="code-block is-bare">
      <pre ref={pre} tabIndex={0} aria-label={path}>
        <code>
          {pieces.map((piece, i) => (
            <Piece key={piece.from} {...piece} watch={watch} reader={near.has(i) && colored && colored.at >= piece.from + piece.text.length ? reader : undefined} />
          ))}
        </code>
      </pre>
    </div>
  );
}
