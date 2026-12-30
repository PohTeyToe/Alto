// The page keeps each person's changes in command order. The file decides whether a replay still applies.
import { errorText } from "alto-ui/error-text";
import { StatewireSendError, type Statewire } from "statewire";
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

/** A replay to send: `run` sends its one command and answers the step for the other list (none: a sort undone), and `select` is what it changes, to show. */
type Replay = { run: (commands: Send) => Promise<Step | undefined>; select?: Range };

/**
 * How to take `step` back (`back`) or make it again, on the sheet as the page has it; or the sentence why there is
 * nothing to do. The file can still refuse the command: the step then stays where it is.
 */
function replaying(step: Step, back: boolean, sheet: { cells: Cells; moves: Moves }): Replay | { problem: string } {
  const seen = sheet.moves.n;
  if (step.kind === "cells") {
    const since = movesSince(sheet.moves, step.n);
    if (!since) return { problem: "Rows have moved too many times since that change for its cells to be found again." };
    // Each cell where it is now, its formula reading the cells it read; only the ones still as the step left them.
    const follow = (cell: Cell | null | undefined) => (cell ? { ...cell, input: inputAfter(cell.input, since) } : null);
    const changes: Changes = {};
    const applied = { kind: "cells" as const, before: {} as Snapshot, after: {} as Snapshot, n: seen };
    for (const key of Object.keys(step.before)) {
      const at = addrAfter(key, since);
      if (!at) continue;
      const [before, after] = [follow(step.before[key]), follow(step.after[key])];
      if (!sameCell(sheet.cells[at], back ? after : before)) continue;
      changes[at] = asChange(back ? before : after);
      applied.before[at] = before;
      applied.after[at] = after;
    }
    if (!Object.keys(changes).length) return { problem: `Those cells were changed since, or their rows deleted or sorted, so there's nothing of yours to ${back ? "undo" : "redo"} there.` };
    return { run: (commands) => commands.write(changes, back ? applied.after : applied.before, seen).then(() => applied), select: bounds(Object.keys(changes)) };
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

const UNDO_STEPS = 100;
type Outcome = { accepted: boolean; skipped?: boolean };
type UndoPress = Outcome & { cancel: boolean; cancelled?: boolean; previous?: UndoPress; finished?: boolean };
type Page = {
  commands: Send;
  getState: () => { cells: Cells; moves: Moves } | undefined;
  selectRange: (g: Range) => void;
  setProblem: (problem: string) => void;
};

export function createHistory(redraw: () => void, failed: (e: unknown) => void) {
  const undos: Step[] = [];
  const redos: Step[] = [];
  const refusedSteps = new Set<Step>();
  let turns: Promise<unknown> = Promise.resolve();
  let pending: Outcome | undefined;
  let unpaired: UndoPress | undefined;
  let queuedUndo: UndoPress | undefined;
  let waitingUndos = 0;
  let answered = 0;
  const changes: { answer: number; accepted: boolean }[] = [];

  function inTurn(outcome: Outcome, work: () => Promise<unknown> | undefined) {
    pending = outcome;
    turns = turns
      .then(work)
      .catch(failed)
      .finally(() => {
        if (pending === outcome) pending = undefined;
        if ("cancel" in outcome) {
          if (--waitingUndos === 0) changes.length = 0;
        } else if (waitingUndos && !outcome.skipped) {
          changes.push({ answer: ++answered, accepted: outcome.accepted });
        }
        redraw();
      });
    redraw();
  }

  /** The command is already on its way. Only recording its answer waits for earlier commands. */
  function track(sent: Promise<Step>) {
    queuedUndo = undefined;
    const change = { accepted: false };
    sent.catch(() => undefined);
    inTurn(change, () =>
      sent.then((step) => {
        change.accepted = true;
        undos.push(step);
        if (undos.length > UNDO_STEPS) undos.shift();
        redos.length = 0;
      }),
    );
  }

  function replay(back: boolean, { commands, getState, selectRange, setProblem }: Page) {
    // Only changes unanswered at the press can be targets. In turn order, later changes haven't answered yet.
    const after = answered;
    const previous = pending;
    const undo: UndoPress | undefined = back ? { cancel: false, accepted: false, previous: unpaired } : undefined;
    const outcome: Outcome = undo ?? { accepted: false };
    // Redo takes the latest unanswered Undo. Only an immediate pair can cancel a cell Undo before it runs.
    const pair = back ? undefined : unpaired;
    if (pair && pair === queuedUndo) pair.cancel = true;
    unpaired = undo ?? (pair?.previous?.finished ? undefined : pair?.previous);
    queuedUndo = undo;
    inTurn(outcome, () => {
      if (queuedUndo === undo) queuedUndo = undefined;
      const target = changes.at(-1);
      if (undo && target && target.answer > after) {
        changes.pop();
        if (!target.accepted) return;
      }
      if (pair && !pair.accepted) {
        outcome.accepted = !!pair.cancelled;
        outcome.skipped = !pair.cancelled;
        return;
      }
      const [from, to] = back ? [undos, redos] : [redos, undos];
      const step = from.at(-1);
      if (undo?.cancel && step?.kind === "cells") {
        undo.cancelled = true;
        return;
      }
      const sheet = getState();
      if (!sheet) return;
      if (!step) {
        // Let Redo through after an extra Undo, unless the file refused what it followed.
        outcome.accepted = previous?.accepted ?? true;
        outcome.skipped = !back;
        return;
      }
      if (refusedSteps.has(step)) return;
      const plan = replaying(step, back, sheet);
      if ("problem" in plan) {
        from.pop();
        setProblem(plan.problem);
        return;
      }
      if (plan.select) selectRange(plan.select);
      return plan.run(commands).then(
        (next) => {
          from.pop();
          if (next) to.push(next);
          outcome.accepted = true;
        },
        (e: unknown) => {
          const code = e instanceof StatewireSendError && e.failure.fate === "rejected" ? e.failure.code : undefined;
          if (step.kind === "cells" || (code !== "changed" && code !== "moved")) {
            // Presses already waiting must leave a retryable step for a fresh press.
            refusedSteps.add(step);
            void turns.then(() => refusedSteps.delete(step));
            throw e;
          }
          from.pop();
          setProblem(`${errorText(e)} That step is off your ${back ? "undo" : "redo"} list; the ones before it are still there.`);
        },
      );
    });
    if (undo) {
      waitingUndos++;
      void turns.then(() => {
        undo.finished = true;
        undo.previous = undefined;
        if (unpaired === undo) unpaired = undefined;
      });
    }
  }

  return {
    track,
    replay,
    get canUndo() {
      return !!pending || undos.length > 0;
    },
    get canRedo() {
      return !!pending || redos.length > 0;
    },
  };
}
