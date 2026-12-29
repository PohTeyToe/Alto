// Shadow-DOM shell command renderer, heredoc highlighter, indent guides, and statement boxes for transcript.tsx.
import type { Action } from "@assistant-ui/trajectory";
import { BAKEOFF_NAMESPACE, type BakeoffCommand } from "@assistant-ui/trajectory/convert";
import {
  attachBefore,
  piecesOf,
  statementsOf,
  statementState,
  writtenText,
  type CommandPiece as HeredocPiece,
  type CommandStatement as Statement,
  type Role,
} from "@assistant-ui/trajectory/tree";
import { File, MultiFileDiff } from "@pierre/diffs/react";
import * as Popover from "@radix-ui/react-popover";
import { fold } from "cmdfold";
import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type RefObject } from "react";
import { THEMES } from "../code-theme.ts";
import { actionFailed } from "../trajectory.ts";
import { CLEAR, COMMAND, Response, callTitle } from "./response-popover.tsx";

/**
 * A piece moved right by whole columns, in the code's own columns: a heredoc's body a
 * step (2) in from the line that opens it, its closing word under that line. Indent guides are drawn over the
 * whole command (useGuides).
 */
const shifted = (p: Piece) => {
  const ch = p.body ? 2 : p.shift;
  return ch ? `[data-line] { margin-inline-start: ${ch}ch; }` : "";
};

/** How a call ended: failed (an error result), done (a result came back), or unknown (none in the trace). */
const stateOf = (action: Action) => (actionFailed(action) ? "failed" : action.output || action.end_time ? "done" : "unknown");

/**
 * A piece of a command (@assistant-ui/trajectory/tree's piecesOf), named for Diffs: bash, or a heredoc's body named for the file it writes
 * (`cat > vite.config.ts <<'EOF'`), so Diffs picks its language from the name as the Code tab's does, else plain text.
 */
export type Piece = HeredocPiece & { name: string; lang?: "bash" | "text" };

const named = (parts: HeredocPiece[]): Piece[] =>
  parts.map((p) => ({
    ...p,
    ...(!p.body ? { name: "command.sh", lang: "bash" as const } : p.target ? { name: p.target.split("/").pop()! } : { name: "heredoc.txt", lang: "text" as const }),
  }));

/** A folded command as pieces to highlight, on one grid of whole columns (@assistant-ui/trajectory/tree's piecesOf). */
export const pieces = (command: string): Piece[] => named(piecesOf(command));

/** Lucide's "terminal" (ISC), the >_ before a shell command, colored by how the call ended (styles/transcript.css). */
const TerminalIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <polyline points="4 17 10 11 4 5" />
    <line x1="12" x2="20" y1="19" y2="19" />
  </svg>
);

interface Guide {
  left: number;
  top: number;
  height: number;
  diff?: "add" | "del";
}

/**
 * A command's indent guides, as an editor draws them (VS Code's): at each indent column (every 2), a line from the
 * first to the last of a run of lines nested deeper than that column, blank lines inside it included, line box to
 * line box, flush with the diff and statement highlights. The command's lines are on one grid: a piece's lines start at its column (`data-base`: a heredoc's body
 * 2 in from the line that opens it), plus their own indentation. Measured from the drawn lines, again when they
 * change or wrap differently.
 */
function useGuides(ref: RefObject<HTMLSpanElement | null>, parts: Piece[]): Guide[] {
  const [guides, setGuides] = useState<Guide[]>([]);
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    const measure = (): boolean => {
      const origin = box.getBoundingClientRect();
      const lines: { indent?: number; top: number; bottom: number; diff?: "add" | "del"; diffCol?: number }[] = [];
      let col0: number | undefined;
      let ch = 0;
      for (const piece of box.querySelectorAll<HTMLElement>(".shell-piece")) {
        const root = piece.querySelector("diffs-container")?.shadowRoot;
        // Not drawn yet: the observers below measure again once it is.
        if (!root?.querySelector("[data-line]")) return false;
        const base = Number(piece.dataset.base ?? 0);
        const isDiff = piece.dataset.diff !== undefined;
        for (const line of root.querySelectorAll<HTMLElement>("[data-line]")) {
          const r = line.getBoundingClientRect();
          const text = line.textContent ?? "";
          if (col0 === undefined) {
            const style = getComputedStyle(line);
            ch = parseFloat(style.fontSize) * 0.6;
            const probe = document.createElement("canvas").getContext("2d");
            if (probe) {
              probe.font = `${style.fontSize} ${style.fontFamily}`;
              ch = probe.measureText("0").width;
            }
            // Where the line's text starts: its padding less its (hanging) text indent (hang).
            col0 = r.left + parseFloat(style.paddingInlineStart) + parseFloat(style.textIndent) - origin.left - base * ch;
          }
          const blank = text.trim() === "";
          const lineType = isDiff ? line.getAttribute("data-line-type") : null;
          const diff: "add" | "del" | undefined =
            lineType === "change-addition" ? "add" : lineType === "change-deletion" ? "del" : undefined;
          // Diff lines carry their add/del marker on the heredoc's outer guide column (`base - 2`), even when blank.
          const diffCol = isDiff && base >= 2 ? base - 2 : undefined;
          lines.push({
            ...((!blank || isDiff) && { indent: base + (blank ? 0 : /^ */.exec(text)![0].length) }),
            top: r.top - origin.top,
            bottom: r.bottom - origin.top,
            ...(diff && { diff }),
            ...(diffCol !== undefined && { diffCol }),
          });
        }
      }
      if (col0 === undefined) return false;
      const out: Guide[] = [];
      const deepest = Math.max(0, ...lines.map((l) => l.indent ?? 0));
      for (let col = 0; col < deepest; col += 2) {
        let start = -1;
        let end = -1;
        const flush = () => {
          if (start < 0) return;
          // Split the guide along a diff's outer column by add/del/context so the 1px line itself turns green/red.
          let segStart = start;
          const segDiff = (i: number) => (lines[i]!.diffCol === col ? lines[i]!.diff : undefined);
          for (let i = start; i <= end; i++) {
            const cur = segDiff(i);
            const next = i < end ? segDiff(i + 1) : Symbol();
            if (cur !== next) {
              const top = lines[segStart]!.top;
              const bottom = lines[i]!.bottom;
              if (bottom > top) out.push({ left: col0! + col * ch, top, height: bottom - top, ...(cur && { diff: cur }) });
              segStart = i + 1;
            }
          }
          start = end = -1;
        };
        lines.forEach((l, i) => {
          if (l.indent === undefined) return; // a blank line belongs to the run around it
          if (l.indent > col) {
            // A run starts at the line under its parent, the last line at this column or less.
            if (start < 0) start = i;
            end = i;
          } else {
            flush();
          }
        });
        flush();
      }
      setGuides((before) => (JSON.stringify(before) === JSON.stringify(out) ? before : out));
      return true;
    };
    // Diffs draws each piece in a shadow root of its own, after this mounts: measure once they are all drawn, then
    // whenever one redraws or the box changes width (lines wrap differently).
    const resize = new ResizeObserver(() => void measure());
    const mutations = new MutationObserver(() => void measure());
    const watched = new Set<Element>();
    // Each piece's shadow root is there once its element upgrades; watch each as it comes, then measure on what
    // Diffs draws in it and on the box's size, never on a timer.
    const watch = () => {
      let all = true;
      for (const host of box.querySelectorAll("diffs-container")) {
        if (watched.has(host)) continue;
        if (!host.shadowRoot) {
          all = false;
          continue;
        }
        mutations.observe(host.shadowRoot, { childList: true, subtree: true });
        watched.add(host);
      }
      return all;
    };
    resize.observe(box);
    let frame = 0;
    const upgrade = () => {
      if (!watch()) frame = requestAnimationFrame(upgrade);
      measure();
    };
    upgrade();
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      mutations.disconnect();
    };
  }, [ref, parts.length]);
  return guides;
}

/** A statement's boxes, in the command's box: one a line it takes, from its first character to its last. */
type Boxes = { left: number; top: number; width: number; height: number }[];

/**
 * Each statement's boxes, measured from the drawn text (Diffs draws each piece in a shadow root of its own): again
 * when a piece redraws or the command's width changes, as useGuides measures.
 */
function useStatementBoxes(ref: RefObject<HTMLSpanElement | null>, parts: Piece[], statements: Statement[] | undefined): Boxes[] {
  const [boxes, setBoxes] = useState<Boxes[]>([]);
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box || !statements?.length) return;
    const lineOf = (g: number) => {
      const i = parts.findIndex((p) => g >= p.from && g < p.from + p.text.split("\n").length);
      const root = box.querySelectorAll(".shell-piece")[i]?.querySelector("diffs-container")?.shadowRoot;
      return root?.querySelector<HTMLElement>(`[data-line="${g - parts[i]!.from + 1}"]`) ?? undefined;
    };
    /** The text node and offset at column `col` of a drawn line. */
    const at = (line: HTMLElement, col: number): [Node, number] => {
      const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
      let last: Node = line;
      let left = col;
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const text = node.textContent ?? "";
        // Columns count the text's own characters, not the wrap hints (breakHints).
        for (let i = 0; i < text.length; i++) {
          if (text[i] === "\u200B" || text[i] === "\u2060") continue;
          if (left === 0) return [node, i];
          left--;
        }
        last = node;
      }
      return [last, last.textContent?.length ?? 0];
    };
    const measure = () => {
      const origin = box.getBoundingClientRect();
      const out: Boxes[] = [];
      for (const s of statements) {
        const rects: Boxes = [];
        for (let g = s.line; g <= s.endLine; g++) {
          const pieceIdx = parts.findIndex((p) => g >= p.from && g < p.from + p.text.split("\n").length);
          const piece = parts[pieceIdx];
          if (piece?.body) {
            const el = box.querySelectorAll<HTMLElement>(".shell-piece")[pieceIdx];
            if (!el) return;
            const r = el.getBoundingClientRect();
            if (r.width && r.height) rects.push({ left: r.left - origin.left - 2, top: r.top - origin.top, width: r.width + 4, height: r.height });
            g = piece.from + piece.text.split("\n").length - 1;
            continue;
          }
          const line = lineOf(g);
          if (!line) return;
          const text = plain(line.textContent ?? "");
          const from = g === s.line ? s.start : text.length - text.trimStart().length;
          const to = g === s.endLine ? Math.min(s.end, text.length) : text.length;
          if (to <= from) continue;
          const range = document.createRange();
          range.setStart(...at(line, from));
          range.setEnd(...at(line, to));
          // One box a row the text takes (a long line wraps): its fragments' union.
          const rows = new Map<number, DOMRect[]>();
          for (const r of range.getClientRects()) if (r.width) (rows.get(Math.round(r.top)) ?? rows.set(Math.round(r.top), []).get(Math.round(r.top))!).push(r);
          for (const row of rows.values()) {
            const left = Math.min(...row.map((r) => r.left));
            const right = Math.max(...row.map((r) => r.right));
            const top = Math.min(...row.map((r) => r.top));
            const bottom = Math.max(...row.map((r) => r.bottom));
            rects.push({ left: left - origin.left - 2, top: top - origin.top, width: right - left + 4, height: bottom - top });
          }
        }
        out.push(rects);
      }
      setBoxes((before) => (JSON.stringify(before) === JSON.stringify(out) ? before : out));
    };
    const resize = new ResizeObserver(measure);
    const mutations = new MutationObserver(measure);
    const watched = new Set<Element>();
    let frame = 0;
    const watch = () => {
      let all = true;
      for (const host of box.querySelectorAll("diffs-container")) {
        if (watched.has(host)) continue;
        if (!host.shadowRoot) {
          all = false;
          continue;
        }
        mutations.observe(host.shadowRoot, { childList: true, subtree: true });
        watched.add(host);
      }
      if (!all) frame = requestAnimationFrame(watch);
      measure();
    };
    resize.observe(box);
    watch();
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      mutations.disconnect();
    };
  }, [ref, parts, statements]);
  return boxes;
}

const SKIPPED = "Didn't run: an earlier command failed";

export function Command({ action, cwd }: { action: Action; cwd?: string }) {
  const state = stateOf(action);
  const command = action.canonical!.shell_command!.command;
  const recorded = (action.extensions?.[BAKEOFF_NAMESPACE] as { commands?: BakeoffCommand[] } | undefined)?.commands;
  const { parts, statements, rowRole } = useMemo(() => {
    const folded = fold(command).text;
    const lines = folded.split("\n");
    const rawParts = piecesOf(folded);
    const statements = recorded && statementsOf(lines, rawParts, recorded);
    const parts = named(attachBefore(rawParts, statements));
    // No record of what ran: the statements as the command reads.
    const roles: Role[] = (statements?.length ? statements : statementsOf(lines, rawParts, [])).map((s) => s.role);
    const rowRole: Role = roles.includes("edit") ? "edit" : roles.length > 0 && roles.every((r) => r === "read") ? "read" : "neutral";
    return { parts, statements, rowRole };
  }, [command, recorded]);
  const box = useRef<HTMLSpanElement>(null);
  const guides = useGuides(box, parts);
  const boxes = useStatementBoxes(box, parts, statements);
  const [hover, setHover] = useState<number>();
  const [markHover, setMarkHover] = useState(false);
  /** The statement under the pointer. */
  const under = (e: MouseEvent) => {
    const origin = box.current?.getBoundingClientRect();
    if (!origin) return undefined;
    const x = e.clientX - origin.left;
    const y = e.clientY - origin.top;
    const i = boxes.findIndex((rects) => rects.some((r) => x >= r.left && x <= r.left + r.width && y >= r.top && y <= r.top + r.height));
    return i < 0 ? undefined : i;
  };
  // What's open: the statement a click picked (one that ran), or the whole call (-1: without Bakeoff's record, or from
  // the keyboard). A click on what's open closes it.
  const [opened, setOpened] = useState<number>();
  const row = useRef<HTMLButtonElement>(null);
  const toggle = (e: MouseEvent<HTMLButtonElement>) => {
    const i = !statements || e.detail === 0 ? -1 : (under(e) ?? -2);
    if (i === -2 || (i >= 0 && statements![i]!.ran === "skipped")) return setOpened(undefined);
    setOpened(opened === i ? undefined : i);
  };
  // Where it points: the open statement's first box, or the row. Its context element is the row, so the popover
  // follows it as the transcript scrolls (floating-ui watches the row's scrolling ancestors).
  const anchor = useMemo(
    () => ({
      current: {
        get contextElement() {
          return row.current ?? undefined;
        },
        getBoundingClientRect: () => {
          const r = row.current?.getBoundingClientRect() ?? new DOMRect();
          const origin = box.current?.getBoundingClientRect();
          const first = opened !== undefined && opened >= 0 ? boxes[opened]?.[0] : undefined;
          return origin && first ? new DOMRect(origin.left + first.left, origin.top + first.top, first.width, first.height) : r;
        },
      },
    }),
    [opened, boxes],
  );
  const pickedStmt = opened !== undefined && opened >= 0 ? statements?.[opened] : undefined;
  const picked = pickedStmt?.ran;
  const hovered = hover === undefined ? undefined : statements?.[hover];
  return (
    <Popover.Root open={opened !== undefined} onOpenChange={(open) => !open && setOpened(undefined)}>
      <Popover.Anchor virtualRef={anchor} />
      <button
        ref={row}
        type="button"
        className="shell-row"
        data-statements={statements ? "" : undefined}
        data-role={rowRole}
        data-state={state}
        aria-haspopup="dialog"
        aria-expanded={opened !== undefined}
        aria-label={`${callTitle(action, cwd)}: show the response`}
        title={hovered?.ran === "skipped" ? SKIPPED : hovered?.ran.exit_code === undefined && hovered ? "Exit status not recorded" : undefined}
        // The row is outside the popover, so Radix would close it on this press: the click decides instead.
        onPointerDown={(e) => opened !== undefined && e.stopPropagation()}
        onClick={toggle}
        onMouseMove={(e) => statements && setHover(under(e))}
        onMouseLeave={() => {
          setHover(undefined);
          setMarkHover(false);
        }}
      >
        <span
          className="shell-mark"
          data-state={state}
          title={state === "failed" ? "Failed" : state === "done" ? "Done" : undefined}
          onMouseEnter={() => setMarkHover(true)}
          onMouseLeave={() => setMarkHover(false)}
        >
          <TerminalIcon />
        </span>
        <span
          className="shell-command"
          ref={box}
          data-hover={hover !== undefined || undefined}
          style={(markHover ? { "--st-all": 1 } : hover !== undefined ? { [`--st-${hover}`]: 1 } : undefined) as CSSProperties | undefined}
        >
          {boxes.map((rects, i) => {
            const stmt = statements![i]!;
            return rects.map((r, j) => (
              <span
                key={`${i}-${j}`}
                className="statement"
                data-state={statementState(stmt)}
                data-role={stmt.role}
                data-first={j === 0 || undefined}
                data-hover={markHover || hover === i || undefined}
                style={r}
                aria-hidden="true"
              />
            ));
          })}
          {parts.map((p, i) => (
            <CommandPiece key={i} piece={p} marks={statements && marksOf(p, statements)} />
          ))}
          {guides.map((g, i) => (
            <span key={i} className="indent-guide" data-diff={g.diff} style={{ left: g.left, top: g.top, height: g.height }} aria-hidden="true" />
          ))}
        </span>
      </button>
      {opened !== undefined && (
        <Response
          action={action}
          cwd={cwd}
          command={picked && picked !== "skipped" ? picked : undefined}
          pipedTo={picked && picked !== "skipped" ? pickedStmt?.pipedTo : undefined}
          onClose={() => row.current?.focus()}
        />
      )}
    </Popover.Root>
  );
}

/**
 * Where a long line may wrap: never after a hyphen inside a word (`@assistant-ui`: a word joiner after it), and after a
 * path's `/` as well as at spaces (a zero-width space after it); `overflow-wrap: anywhere` (COMMAND) breaks a token
 * only when nothing else fits. Both marks are invisible and left out wherever the text's columns are counted (plain).
 */
const HINT = /[\u200B\u2060]/g;
const plain = (text: string) => text.replace(HINT, "");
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

/**
 * One piece of a command, highlighted. A heredoc's closing line is all delimiter; on the line that opens one, the
 * tokens that make up `<<'EOF'` are marked after Diffs draws them (again whenever it draws them again).
 */
/** The piece's lines that never ran (faded and struck through) or are read-only (faded until that statement or the bash icon is hovered). */
function marksOf(p: Piece, statements: Statement[]): string {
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

function CommandPiece({ piece: p, marks }: { piece: Piece; marks?: string }) {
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
