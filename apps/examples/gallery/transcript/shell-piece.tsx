// Shadow-DOM piece renderer, heredoc highlighter, and wrap hints for shell commands.
import {
  writtenText,
  type CommandPiece as HeredocPiece,
  type CommandStatement as Statement,
} from "@assistant-ui/trajectory/tree";
import { File, MultiFileDiff } from "@pierre/diffs/react";
import { useLayoutEffect, useRef } from "react";
import { THEMES } from "../code-theme.ts";
import { CLEAR, COMMAND } from "./response-popover.tsx";

/**
 * A piece of a command (@assistant-ui/trajectory/tree's piecesOf), named for Diffs: bash, or a heredoc's body named for the file it writes
 * (`cat > vite.config.ts <<'EOF'`), so Diffs picks its language from the name as the Code tab's does, else plain text.
 */
export type Piece = HeredocPiece & { name: string; lang?: "bash" | "text" };

export const named = (parts: HeredocPiece[]): Piece[] =>
  parts.map((p) => ({
    ...p,
    ...(!p.body ? { name: "command.sh", lang: "bash" as const } : p.target ? { name: p.target.split("/").pop()! } : { name: "heredoc.txt", lang: "text" as const }),
  }));

/**
 * A piece moved right by whole columns, in the code's own columns: a heredoc's body a
 * step (2) in from the line that opens it, its closing word under that line. Indent guides are drawn over the
 * whole command (useGuides).
 */
const shifted = (p: Piece) => {
  const ch = p.body ? 2 : p.shift;
  return ch ? `[data-line] { margin-inline-start: ${ch}ch; }` : "";
};

/**
 * Where a long line may wrap: never after a hyphen inside a word (`@assistant-ui`: a word joiner after it), and after a
 * path's `/` as well as at spaces (a zero-width space after it); `overflow-wrap: anywhere` (COMMAND) breaks a token
 * only when nothing else fits. Both marks are invisible and left out wherever the text's columns are counted (plain).
 */
const HINT = /[\u200B\u2060]/g;
export const plain = (text: string) => text.replace(HINT, "");

function breakHints(root: ShadowRoot) {
  for (const line of root.querySelectorAll("[data-line]")) {
    const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent ?? "";
      const hinted = text.replace(/([\w@.])-(?=[\w@])/g, "$1-\u2060").replace(/\/(?=[^\s\u200B/])/g, "/\u200B");
      if (hinted !== text) node.textContent = hinted;
    }
  }
}

/**
 * A soft-wrapped line's rest hangs 4 columns in from where its text starts (past its own indentation), so it never
 * reads as a line of its own; the line's first row stays where it was.
 */
const hang = (p: Piece) =>
  p.text
    .split("\n")
    .map((l, i) => {
      const at = /^ */.exec(l)![0].length + 4;
      return `[data-line="${i + 1}"] { padding-inline-start: ${at}ch !important; text-indent: -${at}ch; }`;
    })
    .join(" ");

/** Marks the tokens that make up each `<<'EOF'` on the piece's last line, by where it is on the line, for DELIMITER. */
function markDelimiter(root: ShadowRoot, opens: readonly { at: number; length: number }[]) {
  const line = [...root.querySelectorAll("[data-line]")].pop();
  if (!line) return;
  let offset = 0;
  const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const end = offset + plain(node.textContent ?? "").length;
    const span = node.parentElement;
    const inOpen = opens.some((open) => end > open.at && offset < open.at + open.length);
    if (span && span !== line && inOpen && plain(node.textContent ?? "").trim() && !span.hasAttribute("data-delimiter")) span.setAttribute("data-delimiter", "");
    offset = end;
  }
}

/** A heredoc's delimiter, `<<'EOF'` and its closing `EOF`: one muted pair, whatever the bash grammar made of them. */
const DELIMITER = "[data-delimiter] { color: var(--muted) !important; }";

/** The piece's lines that never ran (faded and struck through) or are read-only (faded until that statement or the bash icon is hovered). */
export function marksOf(p: Piece, statements: Statement[]): string {
  const count = p.text.split("\n").length;
  const rules: string[] = [];
  statements.forEach((s, idx) => {
    const start = Math.max(s.line, p.from);
    const end = Math.min(s.endLine, p.from + count - 1);
    if (start > end) return;
    for (let g = start; g <= end; g++) {
      const lineNum = g - p.from + 1;
      if (s.ran === "skipped") {
        if (g === s.line) {
          rules.push(`[data-line="${lineNum}"] { opacity: 0.45; text-decoration: line-through; text-decoration-color: color-mix(in srgb, currentColor 60%, transparent); }`);
        }
      } else if (s.role === "read") {
        rules.push(`[data-line="${lineNum}"] { opacity: var(--st-all, var(--st-${idx}, 0.48)); transition: opacity 0.12s ease; }`);
      }
    }
  });
  return rules.join(" ");
}

const DIFF_CSS = `${CLEAR} pre, code { margin-block: 0; padding-block: 0; } code { display: block !important; overflow-x: hidden; scrollbar-width: none; } [data-gutter] { display: none !important; } [data-line] { padding-inline-start: 2ch !important; padding-inline-end: 0 !important; hyphens: none !important; word-break: normal !important; overflow-wrap: anywhere !important; }`;

/**
 * One piece of a command, highlighted. A heredoc's closing line is all delimiter; on the line that opens one, the
 * tokens that make up `<<'EOF'` are marked after Diffs draws them (again whenever it draws them again).
 */
export function CommandPiece({ piece: p, marks }: { piece: Piece; marks?: string }) {
  const el = useRef<HTMLSpanElement>(null);
  const opensKey = p.opens?.map((open) => `${open.at}:${open.length}`).join(",");
  useLayoutEffect(() => {
    const host = el.current?.querySelector("diffs-container");
    if (!(host instanceof HTMLElement)) return;
    const opens = p.opens;
    const prepare = (root: ShadowRoot) => {
      if (opens) markDelimiter(root, opens);
      if (p.before === undefined) breakHints(root);
    };
    let observer: MutationObserver | undefined;
    const start = () => {
      const root = host.shadowRoot;
      if (!root) return false;
      prepare(root);
      observer = new MutationObserver(() => prepare(root));
      observer.observe(root, { childList: true, subtree: true });
      return true;
    };
    let frame = 0;
    const wait = () => {
      if (!start()) frame = requestAnimationFrame(wait);
    };
    wait();
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
    };
  }, [opensKey, p.before]);
  const outer = p.body ? Math.max(0, (p.shift ?? 2) - 2) : 0;
  if (p.before !== undefined) {
    const afterText = writtenText(p);
    return (
      <span ref={el} className="shell-piece shell-diff" data-diff="" data-base={p.shift ?? 2} data-from={p.from} style={outer ? { marginInlineStart: `${outer}ch` } : undefined}>
        <MultiFileDiff
          oldFile={{ name: p.name, contents: p.before === "" ? "" : `${p.before.replace(/\n$/, "")}\n` }}
          newFile={{ name: p.name, contents: afterText === "" ? "" : `${afterText.replace(/\n$/, "")}\n` }}
          options={{
            theme: THEMES,
            diffStyle: "unified",
            diffIndicators: "none",
            disableFileHeader: true,
            disableLineNumbers: true,
            overflow: "wrap",
            unsafeCSS: DIFF_CSS,
          }}
        />
      </span>
    );
  }
  return (
    <span ref={el} className="shell-piece" data-base={p.body ? (p.shift ?? 2) : (p.shift ?? 0)} data-from={p.from} style={outer ? { marginInlineStart: `${outer}ch` } : undefined}>
      <File
        file={{ name: p.name, contents: p.text, lang: p.lang }}
        options={{
          theme: THEMES,
          disableFileHeader: true,
          disableLineNumbers: true,
          overflow: "wrap",
          unsafeCSS: `${COMMAND} ${shifted(p)} ${hang(p)} ${DELIMITER}${p.closes ? " [data-line] span { color: var(--muted) !important; }" : ""} ${marks ?? ""}`,
        }}
      />
    </span>
  );
}
