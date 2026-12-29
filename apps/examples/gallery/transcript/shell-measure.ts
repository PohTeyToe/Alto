// Shadow-DOM geometry hooks for shell commands: indent guides and recorded statement boxes.
import type { CommandStatement as Statement } from "@assistant-ui/trajectory/tree";
import { useLayoutEffect, useState, type RefObject } from "react";
import { plain, type Piece } from "./shell-piece.tsx";

export interface Guide {
  left: number;
  top: number;
  height: number;
  diff?: "add" | "del";
}

/** A statement's boxes, in the command's box: one a line it takes, from its first character to its last. */
export type Boxes = { left: number; top: number; width: number; height: number }[];

/**
 * Diffs draws each piece in a shadow root of its own, after mount. Watch each shadow root as its custom element
 * upgrades and measure again whenever Diffs redraws or the box resizes, never on a timer.
 */
function observeDiffs(box: HTMLElement, measure: () => void): () => void {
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
}

/**
 * A command's indent guides, as an editor draws them (VS Code's): at each indent column (every 2), a line from the
 * first to the last of a run of lines nested deeper than that column, blank lines inside it included, line box to
 * line box, flush with the diff and statement highlights. The command's lines are on one grid: a piece's lines start at its column (`data-base`: a heredoc's body
 * 2 in from the line that opens it), plus their own indentation. Measured from the drawn lines, again when they
 * change or wrap differently.
 */
export function useGuides(ref: RefObject<HTMLSpanElement | null>, parts: Piece[]): Guide[] {
  const [guides, setGuides] = useState<Guide[]>([]);
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    const measure = () => {
      const origin = box.getBoundingClientRect();
      const lines: { indent?: number; top: number; bottom: number; diff?: "add" | "del"; diffCol?: number }[] = [];
      let col0: number | undefined;
      let ch = 0;
      for (const piece of box.querySelectorAll<HTMLElement>(".shell-piece")) {
        const root = piece.querySelector("diffs-container")?.shadowRoot;
        // Not drawn yet: the observers below measure again once it is.
        if (!root?.querySelector("[data-line]")) return;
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
      if (col0 === undefined) return;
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
    };
    return observeDiffs(box, measure);
  }, [ref, parts.length]);
  return guides;
}

/**
 * Each statement's boxes, measured from the drawn text (Diffs draws each piece in a shadow root of its own): again
 * when a piece redraws or the command's width changes, as useGuides measures.
 */
export function useStatementBoxes(ref: RefObject<HTMLSpanElement | null>, parts: Piece[], statements: Statement[] | undefined): Boxes[] {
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
    return observeDiffs(box, measure);
  }, [ref, parts, statements]);
  return boxes;
}
