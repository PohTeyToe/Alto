// A run against its base: the snapshot its files are compared with, and how they differ from it. A run's files are its
// repository at its end (store.ts), so two runs compare file by file, from what the file keeps already.
//
// The base is a run's own starting point unless the page is told otherwise (?base= in its URL):
//   - a convert run (Play) starts from the files of the run it converts (seed.mjs), so that run is its base, and the
//     diff is exactly what its agent changed;
//   - a build run starts from an empty repository, so against that every file is added. Run on a prompt that ran before
//     (Run again), its base is the last run of the same prompt that finished: what this attempt did differently.
import type { File, Run } from "../backend/src/store";

/** The snapshot a run is compared with: another run's files, or the empty repository every build run starts from. */
export type Base = number | "empty";

/** The base a run is compared with when none is picked, as the top of this file says. */
export function defaultBase(run: Run, runs: readonly Run[]): Base {
  if (run.from !== undefined) return run.from;
  const last = runs.filter((r) => r.id < run.id && r.from === undefined && r.status === "done" && r.prompt === run.prompt).sort((a, b) => b.id - a.id)[0];
  return last ? last.id : "empty";
}

/** The base in a page's query (?base=<run id> or ?base=empty), or undefined for the default. */
export function baseOfQuery(search: string): Base | undefined {
  const v = new URLSearchParams(search).get("base");
  return v === "empty" ? "empty" : v && /^\d+$/.test(v) ? Number(v) : undefined;
}

export type Change = "added" | "changed" | "removed" | "same";

/**
 * A file of the run or of its base, and how it changed. Its line diff isn't here: a page makes that only for a file it
 * shows (lineDiff), so a run of many files, or a big one, costs nothing until it's opened.
 */
export interface Compared {
  path: string;
  change: Change;
  /** The file in the run; a removed one, in the base. */
  file: File;
  /** The file in the base, when it had one. */
  before?: File;
  /** Lines only the run's version has, and only the base's: a count, not a diff, so lines that moved count as kept. */
  add: number;
  del: number;
}

/** A text's lines, as a diff counts them: a last newline ends the last line, it doesn't start another. */
const linesOf = (text: string) => (text ? text.replace(/\n$/, "").split("\n") : []);

/** The lines only `after` has and only `before` has, by count: one pass over each, never a diff. */
export function lineCounts(before: string, after: string): { add: number; del: number } {
  const left = new Map<string, number>();
  for (const l of linesOf(before)) left.set(l, (left.get(l) ?? 0) + 1);
  let add = 0;
  for (const l of linesOf(after)) {
    const n = left.get(l) ?? 0;
    if (n) left.set(l, n - 1);
    else add++;
  }
  let del = 0;
  for (const n of left.values()) del += n;
  return { add, del };
}

/** The run's files against its base's, every path of either, by path. */
export function compare(files: readonly File[], base: readonly File[]): Compared[] {
  const before = new Map(base.map((f) => [f.path, f]));
  const out: Compared[] = files.map((file) => {
    const was = before.get(file.path);
    before.delete(file.path);
    if (!was) return { path: file.path, change: "added", file, add: file.lines, del: 0 };
    if (file.text !== undefined && was.text !== undefined) {
      if (file.text === was.text) return { path: file.path, change: "same", file, before: was, add: 0, del: 0 };
      return { path: file.path, change: "changed", file, before: was, ...lineCounts(was.text, file.text) };
    }
    // A file kept without its text (binary, too large) on either side: changed if anything known of it did.
    const same = file.size === was.size && file.lines === was.lines && file.text === was.text;
    return { path: file.path, change: same ? "same" : "changed", file, before: was, add: same ? 0 : file.lines, del: same ? 0 : was.lines };
  });
  for (const was of before.values()) out.push({ path: was.path, change: "removed", file: was, before: was, add: 0, del: was.lines });
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

/** How many files changed each way, and the lines added and removed. */
export function totals(compared: readonly Compared[]): Record<Change, number> & { add: number; del: number } {
  const t = { added: 0, changed: 0, removed: 0, same: 0, add: 0, del: 0 };
  for (const c of compared) {
    t[c.change]++;
    t.add += c.add;
    t.del += c.del;
  }
  return t;
}
