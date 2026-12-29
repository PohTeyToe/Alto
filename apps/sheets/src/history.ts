// A person's own changes, to undo and redo: what a step keeps, and the one command that takes it back or makes it
// again. No page state in here (main.tsx keeps the two lists); the file decides whether a step can be replayed, in
// the same step as it replays it, so nothing is checked here that could be stale by the time the command arrives.
import type { Statewire } from "statewire";
import type { Commands } from "../backend/src/host";
import { addrAfter, asChange, bounds, inputAfter, movesSince, parseRange, sameCell, type Cell, type Cells, type Changes, type Mend, type Moves, type Range, type Snapshot } from "../shared/sheet";

/**
 * One change, as its command's answer describes it. `n` is the sheet's count of row moves the step's addresses are
 * right for: rows that moved since are followed from there (by the page for cells, by the file for the rest).
 *   cells    each cell changed, as it was and as the change left it (null: empty); replayed cell by cell, and a cell
 *            someone changed since, or whose row is gone or was sorted, is left as it is
 *   sort     where the rows are, the cells the sort changed as they were, and every cell in its rows as it left them;
 *            taken back whole or not at all (a sort undone isn't redone: sort again from the menu)
 *   insert   rows put in before `row` (from 1); taken back only while they are empty, and made again by putting
 *            those rows back
 *   delete   rows deleted from `row`, with their cells (`gone`) and the formulas that read them (`mend`), which go
 *            back together
 */
export type Step =
  | { kind: "cells"; before: Snapshot; after: Snapshot; n: number }
  | { kind: "sort"; range: string; before: Snapshot; rows: Cells; n: number }
  | { kind: "insert"; row: number; count: number; n: number; mend?: Mend }
  | { kind: "delete"; row: number; count: number; gone: Cells; mend: Mend; n: number };

type Send = Statewire.CommandsProxy<Commands>;

/**
 * A replay to send: `run` sends its one command and answers the step for the other list (none: a sort undone), and
 * `select` is what it changes, to show. `cells`: of a step of cells, what each had and has then; one that is `left` to
 * an edit made since isn't written.
 */
export type Replay = { run: (commands: Send) => Promise<Step | undefined>; select?: Range; cells?: Map<string, { was: Cell | null; now: Cell | null; left: boolean }> };

type CellsStep = Extract<Step, { kind: "cells" }>;

/** A step of cells at the addresses they have now, their formulas reading the cells they read; undefined when the rows moved too often since. */
export function rebased(step: CellsStep, moves: Moves): CellsStep | undefined {
  if (step.n === moves.n) return step;
  const since = movesSince(moves, step.n);
  if (!since) return undefined;
  const follow = (cell: Cell | null | undefined) => (cell ? { ...cell, input: inputAfter(cell.input, since) } : null);
  const now: CellsStep = { kind: "cells", before: {}, after: {}, n: moves.n };
  for (const key of Object.keys(step.before)) {
    const at = addrAfter(key, since);
    if (!at) continue;
    now.before[at] = follow(step.before[key]);
    now.after[at] = follow(step.after[key]);
  }
  return now;
}

/**
 * How to take `step` back (`back`) or make it again, on the sheet as the page has it; or the sentence why there is
 * nothing to do. The file can still refuse the command: the step then stays where it is. `isOver`: whether an edit made
 * since, and on its way to the file already, stands in a cell.
 */
export function replaying(step: Step, back: boolean, sheet: { cells: Cells; moves: Moves }, isOver: (at: string) => boolean = () => false): Replay | { problem: string } {
  const seen = sheet.moves.n;
  if (step.kind === "cells") {
    const now = rebased(step, sheet.moves);
    if (!now) return { problem: "Rows have moved too many times since that change for its cells to be found again." };
    // Only the cells still as the step left them.
    const changes: Changes = {};
    const applied: CellsStep = { kind: "cells", before: {}, after: {}, n: seen };
    const cells: NonNullable<Replay["cells"]> = new Map();
    for (const at of Object.keys(now.before)) {
      const [before, after] = [now.before[at] ?? null, now.after[at] ?? null];
      const [was, to] = back ? [after, before] : [before, after];
      const left = isOver(at);
      if (!left && !sameCell(sheet.cells[at], was)) continue;
      if (!left) changes[at] = asChange(to);
      cells.set(at, { was, now: to, left });
      applied.before[at] = before;
      applied.after[at] = after;
    }
    if (!cells.size) return { problem: `Those cells were changed since, or their rows deleted or sorted, so there's nothing of yours to ${back ? "undo" : "redo"} there.` };
    const written = Object.keys(changes);
    if (!written.length) return { run: async () => applied, cells };
    const expected = Object.fromEntries(written.map((at) => [at, cells.get(at)!.was]));
    return { run: (commands) => commands.write(changes, expected, seen).then(() => applied), select: bounds(written), cells };
  }
  if (step.kind === "sort") {
    return { run: (commands) => commands.unsort(step.range, step.before, step.rows, step.n).then(() => undefined), select: parseRange(step.range) };
  }
  // Undoing an insert, or redoing a delete, deletes; the other two put rows in.
  if (step.kind === "insert") {
    if (back) return { run: (commands) => commands.deleteRows(step.row, step.count, step.n, true).then((done) => ({ kind: "insert", row: done.row, count: step.count, mend: done.mend, n: done.moves })) };
    // The rows the undo deleted go back, as deleted rows do (they were empty), and the formulas that read them read
    // them again (`mend`): the delete and this leave no trace, so what was typed in them before the undo is found
    // there again by the steps that follow. Fresh rows put in by a plain insert would be other rows to the file.
    return { run: (commands) => commands.restoreRows(step.row, step.count, {}, step.mend ?? {}, step.n).then((done) => ({ kind: "insert", row: done.row, count: step.count, n: done.moves })) };
  }
  if (back) {
    return {
      run: async (commands) => {
        const done = await commands.restoreRows(step.row, step.count, step.gone, step.mend, step.n);
        // Rows and formula references may have moved between the delete and its undo.
        return { ...step, row: done.row, gone: done.rows, n: done.moves };
      },
    };
  }
  return {
    run: async (commands) => {
      const done = await commands.deleteRows(step.row, step.count, step.n, false, step.gone);
      return { ...step, row: done.row, gone: done.gone, mend: done.mend, n: done.moves };
    },
  };
}
