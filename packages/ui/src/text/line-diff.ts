// How two versions of a text differ, line by line: a unified diff with three lines of context (lineDiff), a git patch
// read back into the same rows (patchLines), side-by-side pairing (splitRows), and line counts (tally).
import { structuredPatch } from "diff";
import { useState } from "react";
import { tooLargeToDiff } from "./diff-counts";

export interface DiffLine {
  kind: "hunk" | "add" | "del" | "same";
  text: string;
  old?: number;
  new?: number;
  /** A removed line's place in the new text: the number the line after it has there. */
  at?: number;
}

/**
 * How long lineDiff may work before it gives up, in milliseconds. Size alone doesn't bound it: diffing takes time in
 * lines times differences, so two 334 KB lockfiles that differ on every line took 21 s, and froze the page.
 */
const DIFF_MS = 200;

const withNewline = (text: string) => (text && !text.endsWith("\n") ? `${text}\n` : text);

/**
 * A unified diff of two texts, three lines of context; empty when no lines differ (including when they differ only in a
 * final newline); undefined when they're too large to diff (tooLargeToDiff) or past DIFF_MS.
 */
export function lineDiff(before: string, after: string): DiffLine[] | undefined {
  if (tooLargeToDiff(before, after)) return undefined;
  const patch = structuredPatch("a", "b", withNewline(before), withNewline(after), "", "", { context: 3, timeout: DIFF_MS });
  if (!patch) return undefined;
  const out: DiffLine[] = [];
  for (const h of patch.hunks) {
    // Written, and numbered, as a patch writes it (the diff package's formatPatch, git), so patchLines reads it back the
    // same: a side with no lines starts at the line before.
    const o = h.oldLines ? h.oldStart : h.oldStart - 1;
    const n = h.newLines ? h.newStart : h.newStart - 1;
    out.push({ kind: "hunk", text: `@@ -${o},${h.oldLines} +${n},${h.newLines} @@` });
    hunkLines(h.lines, o, n, out);
  }
  return out;
}

/**
 * A hunk's lines (each with its sign: `+`, `-` or a space) onto `out`, numbered from the hunk's starts: old for a
 * removed or unchanged line, new for an added or unchanged one, and a removed one's place in the new text (at).
 * Anything else ("\ No newline at end of file") is left out. lineDiff and patchLines both read hunks with it.
 */
function hunkLines(lines: readonly string[], oldStart: number, newStart: number, out: DiffLine[]) {
  let o = oldStart;
  let n = newStart;
  for (const line of lines) {
    const text = line.slice(1);
    if (line[0] === "+") out.push({ kind: "add", text, new: n++ });
    else if (line[0] === "-") out.push({ kind: "del", text, old: o++, at: n });
    else if (line[0] === " ") out.push({ kind: "same", text, old: o++, new: n++ });
  }
}

const HUNK = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

/**
 * A unified patch already made (a git host's, as GitHub gives a pull request's file: its hunks, no file headers) as
 * the rows lineDiff gives: each hunk's header as written, then its lines. Anything before the first hunk is left out.
 */
export function patchLines(patch: string): DiffLine[] {
  const out: DiffLine[] = [];
  const lines = patch.split("\n");
  for (let i = 0; i < lines.length; ) {
    const h = HUNK.exec(lines[i]!);
    if (!h) {
      i++;
      continue;
    }
    out.push({ kind: "hunk", text: lines[i]! });
    let end = i + 1;
    while (end < lines.length && !HUNK.test(lines[end]!)) end++;
    hunkLines(lines.slice(i + 1, end), Number(h[1]), Number(h[2]), out);
    i = end;
  }
  return out;
}

/** One row of a side-by-side diff: a hunk's header across both sides, or a line before (left), after (right) or both. */
type SplitRow = { hunk: string } | { left?: DiffLine; right?: DiffLine };

/**
 * The rows side by side: an unchanged line on both sides; a run of removed lines beside the run of added lines that
 * follows it, paired in order, the longer run's rest beside nothing.
 */
export function splitRows(lines: readonly DiffLine[]): SplitRow[] {
  const out: SplitRow[] = [];
  let i = 0;
  while (i < lines.length) {
    const r = lines[i]!;
    if (r.kind === "hunk") {
      out.push({ hunk: r.text });
      i++;
    } else if (r.kind === "same") {
      out.push({ left: r, right: r });
      i++;
    } else {
      const { dels, adds, end } = runAt(lines, i);
      for (let k = 0; k < Math.max(dels.length, adds.length); k++) {
        const [d, a] = [dels[k], adds[k]];
        out.push({ ...(d !== undefined && { left: lines[d] }), ...(a !== undefined && { right: lines[a] }) });
      }
      i = end;
    }
  }
  return out;
}

/**
 * The removed lines (their indexes) from `i`, then the added lines after them: one run that changed, which ends at an
 * unchanged line, a hunk's header, or a removed line after added ones. splitRows and wordsIn pair lines by it.
 */
export function runAt(lines: readonly DiffLine[], i: number): { dels: number[]; adds: number[]; end: number } {
  const dels: number[] = [];
  const adds: number[] = [];
  while (i < lines.length && lines[i]!.kind === "del") dels.push(i++);
  while (i < lines.length && lines[i]!.kind === "add") adds.push(i++);
  return { dels, adds, end: i };
}

/** Lines added and removed among a diff's rows (LineCounts shows them). */
export function tally(lines: readonly DiffLine[]): { add: number; del: number } {
  let add = 0;
  let del = 0;
  for (const l of lines) {
    if (l.kind === "add") add++;
    else if (l.kind === "del") del++;
  }
  return { add, del };
}

/**
 * How many rows DiffRows and DiffView draw at first, and more each time they're asked: drawing is the cost past the
 * diff itself (in Chromium, all 30,000 rows of a diff took 0.9 s and 131,000 took 16 s), and a page may draw several
 * diffs at once. A row is a line or a hunk's header (or gap), and the button counts rows both times. A page drawing
 * its own rows (the Board's diff viewer, side by side and highlighted) draws as many at a time.
 */
export const DIFF_ROWS = 2000;

/** How many of `rows` to draw so far, and the button's words and press when more remain; starts over at the first chunk for another diff. */
export function useDiffChunks(rows: readonly unknown[] | undefined): { shown: number; more?: string; showMore: () => void } {
  const [chunks, setChunks] = useState(1);
  const [forRows, setForRows] = useState(rows);
  if (forRows !== rows) {
    setForRows(rows);
    setChunks(1);
  }
  const total = rows?.length ?? 0;
  const shown = Math.min(total, chunks * DIFF_ROWS);
  const left = total - shown;
  return {
    shown,
    more: left > 0 ? (left > DIFF_ROWS ? `Show ${DIFF_ROWS.toLocaleString("en")} more (${left.toLocaleString("en")} left)` : `Show the last ${left.toLocaleString("en")}`) : undefined,
    showMore: () => setChunks((n) => n + 1),
  };
}
