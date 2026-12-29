// How two versions of a text differ, line by line, and those lines drawn as a code diff (DiffRows): both line numbers,
// added lines green and removed red, a changed line's changed words darker. For apps that show code or text changing
// (Forge's commits, Bakeoff's runs against a base, Blueprints' changes: the unified diff its LiveWorker makes, and
// the Board's pull requests: a patch GitHub made, patchLines, side by side too, splitRows). The `diff` package does the
// diffing. What a page knows of a change before it diffs it is alto-ui/diff-counts'.
import { diffWordsWithSpace } from "diff";
import { memo, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { cn } from "../controls/cn";
import { hasMarks, MARKS_NOTE, showMarks } from "./hidden-marks";
import { DIFF_ROWS, lineDiff, patchLines, runAt, splitRows, tally, type DiffLine } from "./line-diff";

export { DIFF_ROWS, lineDiff, patchLines, splitRows, tally, type DiffLine };

/**
 * How long DiffRows may spend on one chunk's changed words, in milliseconds; the chunk's lines past it are drawn
 * tinted, without their words. Words take time in a line's length times its changes: in Node, 1,000 pairs of 80
 * characters took 9 ms, of 300 characters with nothing in common 320 ms, and two 20,000-character lines 2.6 s.
 */
const WORDS_MS = 50;

/**
 * Each paired line's words (lines `from` to `to`; a pair is a run's i-th removed line and its i-th added one, as
 * splitRows pairs them), the words only its side has marked; a pair keeping too little in common to help is left out.
 * Pairs are worked through in order until WORDS_MS is spent, each given only what's left of it.
 */
function wordsIn(lines: readonly DiffLine[], from: number, to: number): Map<number, ReactNode[]> {
  const out = new Map<number, ReactNode[]>();
  const started = performance.now();
  // The run the chunk starts in may start before it.
  let i = from;
  while (i > 0 && lines[i - 1]!.kind !== "same" && lines[i - 1]!.kind !== "hunk") i--;
  while (i < to) {
    const { dels, adds, end } = runAt(lines, i);
    if (end === i) {
      i++;
      continue;
    }
    for (let k = 0; k < Math.min(dels.length, adds.length); k++) {
      const [d, a] = [dels[k]!, adds[k]!];
      if (a < from || d >= to) continue;
      const left = WORDS_MS - (performance.now() - started);
      if (left <= 0) return out;
      const w = words(lines[d]!.text, lines[a]!.text, left);
      if (w) out.set(d, w.old).set(a, w.new);
    }
    i = end;
  }
  return out;
}

/**
 * Lines a and b as the words that stayed and changed, each side marking its own; null when under 40% of the longer
 * line stayed (too little for marks to help), or when diffing them took past `ms`.
 */
function words(a: string, b: string, ms: number): { old: ReactNode[]; new: ReactNode[] } | null {
  const parts = diffWordsWithSpace(a, b, { timeout: ms });
  if (!parts) return null;
  const kept = parts.filter((p) => !p.added && !p.removed).reduce((n, p) => n + p.value.trim().length, 0);
  if (kept < 0.4 * Math.max(a.trim().length, b.trim().length)) return null;
  const side = (drop: "added" | "removed", tint: string) =>
    parts
      .filter((p) => !p[drop])
      .map((p, i) =>
        p.added || p.removed ? (
          <mark key={i} className={`rounded-sm text-inherit ${tint}`}>
            {p.value}
          </mark>
        ) : (
          p.value
        ),
      );
  return { old: side("added", "bg-rose-500/[0.18] dark:bg-rose-400/[0.22]"), new: side("removed", "bg-emerald-500/[0.18] dark:bg-emerald-400/[0.22]") };
}

/**
 * Lines added and removed, as every Alto page shows them (a changed file's box, a run's or a change's total): +n green,
 * −n red, thousands separated. A side left undefined isn't shown: a file added has nothing removed to say.
 */
export function LineCounts({ add, del, className }: { add?: number; del?: number; className?: string }) {
  return (
    <span className={cn("tabular-nums", className)}>
      {add !== undefined && <span className="text-emerald-600 dark:text-emerald-400">{`+${add.toLocaleString("en")}`}</span>}
      {add !== undefined && del !== undefined && " "}
      {del !== undefined && <span className="text-red-600 dark:text-red-400">{`−${del.toLocaleString("en")}`}</span>}
    </span>
  );
}

/**
 * A hunk's header in words: the line of the new text it starts at ("New text" when there was none before, "All of it
 * removed" when none is left), then any context the header carries (a git host's function name).
 */
function heading(text: string): string {
  const h = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@ ?(.*)$/.exec(text);
  if (!h) return text;
  const where = h[1] === "0" ? "New text" : h[2] === "0" ? "All of it removed" : `Line ${h[2]}`;
  return h[3] ? `${where} · ${h[3]}` : where;
}

/** A line's tint and ink, matching nomOS's code block. */
const TINT = { add: "bg-emerald-500/[0.08] dark:bg-emerald-400/[0.09]", del: "bg-rose-500/[0.07] dark:bg-rose-400/[0.09]", same: "" };
const INK = { add: "text-emerald-800 dark:text-emerald-200", del: "text-rose-800 dark:text-rose-200", same: "" };

/**
 * A diff's rows, the one way Alto draws a code diff (Forge's commits, Bakeoff's runs, Blueprints' changes): each
 * hunk under a header saying where it starts, each line with both its numbers, tinted, a changed line's changed words
 * marked (wordsIn), long lines wrapped. Every row says its kind (data-kind: hunk, add, del, same); a line says its place
 * in the new text (data-line; a removed line, the place it left), which Blueprints quotes a selection by. No rows at all
 * say "No line changes." Hidden direction marks are shown (alto-ui/hidden-marks), and a line above says so.
 */
export function DiffRows({ lines: given }: { lines: readonly DiffLine[] }) {
  const marked = useMemo(() => given.some((l) => hasMarks(l.text)), [given]);
  const lines = useMemo(() => (marked ? given.map((l) => ({ ...l, text: showMarks(l.text) })) : given), [given, marked]);
  const [chunks, setChunks] = useState(1);
  // Another diff opens at its first chunk again.
  const [shownLines, setShownLines] = useState(lines);
  if (shownLines !== lines) {
    setShownLines(lines);
    setChunks(1);
  }
  // Both number columns as wide as the largest number.
  const width = useMemo(() => {
    let most = 0;
    for (const l of lines) most = Math.max(most, l.old ?? 0, l.new ?? 0);
    return `${Math.max(2, String(most).length)}ch`;
  }, [lines]);
  if (!lines.length) return <p className="px-3 py-2 text-meta text-muted-foreground">No line changes.</p>;
  const shown = Math.min(lines.length, chunks * DIFF_ROWS);
  const left = lines.length - shown;
  return (
    <div className="font-mono text-meta leading-5" style={{ "--diff-num": width } as CSSProperties}>
      {marked && <p className="border-b px-3 py-2 font-sans text-muted-foreground">{MARKS_NOTE}</p>}
      {Array.from({ length: Math.ceil(shown / DIFF_ROWS) }, (_, c) => (
        <Rows key={c} lines={lines} from={c * DIFF_ROWS} />
      ))}
      {shown < lines.length && (
        <button type="button" className="w-full border-t px-3 py-2 text-left font-sans text-muted-foreground hover:bg-foreground/[0.04] hover:text-foreground" onClick={() => setChunks((n) => n + 1)}>
          {left > DIFF_ROWS ? `Show ${DIFF_ROWS.toLocaleString("en")} more (${left.toLocaleString("en")} left)` : `Show the last ${left.toLocaleString("en")}`}
        </button>
      )}
    </div>
  );
}

/** One chunk of DIFF_ROWS rows from `from`, drawn once: showing the next chunk leaves the earlier ones alone. */
const Rows = memo(function Rows({ lines, from }: { lines: readonly DiffLine[]; from: number }) {
  const to = Math.min(lines.length, from + DIFF_ROWS);
  const marked = wordsIn(lines, from, to);
  return lines.slice(from, to).map((l, j) => {
    const i = from + j;
    if (l.kind === "hunk")
      return (
        <div key={i} data-kind="hunk" className="border-b bg-muted/60 px-3 py-1 font-sans text-muted-foreground not-first:border-t">
          {heading(l.text)}
        </div>
      );
    return (
      <div key={i} data-kind={l.kind} data-line={l.new ?? l.at} className={cn("grid grid-cols-[var(--diff-num)_var(--diff-num)_1.5ch_1fr] gap-x-1.5 pr-3 pl-1.5", TINT[l.kind])}>
        <span aria-hidden className="text-right text-muted-foreground/70 select-none">{l.old ?? ""}</span>
        <span aria-hidden className="text-right text-muted-foreground/70 select-none">{l.new ?? ""}</span>
        <span aria-label={l.kind === "add" ? "added" : l.kind === "del" ? "removed" : undefined} className={cn("select-none", INK[l.kind])}>
          {l.kind === "add" ? "+" : l.kind === "del" ? "−" : ""}
        </span>
        <span className={cn("min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]", INK[l.kind])}>{marked.get(i) ?? (l.text || " ")}</span>
      </div>
    );
  });
});
