// Undo and Redo while answers are still on their way. A change of cells is sent as it is made; an Undo, a Redo and a
// change of rows wait for the file's answer to everything pressed before them. Three rules say what comes of it:
//   - What a press stands for is decided as it is pressed: the step that is next on its list if everything still
//     unanswered goes through.
//   - In its turn it does that step, if it is the next one on its list then. If not, it does nothing. A change the file
//     refused never got on the list, and an Undo it refused left its step there.
//   - An edit typed while an Undo or a Redo waits stands on what that one leaves in its cells.
import type { Statewire } from "statewire";
import { StatewireSendError } from "statewire";
import type { Commands } from "../backend/src/host";
import { asChange, sameCell, type Cell, type Cells, type Changes, type Moves, type Range, type Snapshot } from "../shared/sheet";
import { rebased, replaying, type Step } from "./history";

/** This person's changes kept to undo. */
const UNDO_STEPS = 100;

/** A change of this person's: its step, which a change of cells has at once and any other when the file answers. A sort undone can't be redone. */
type Change = { step?: Step; sort?: boolean };
/** A press the file hasn't answered: the change itself, or an Undo (`back`) or a Redo of one. */
type Press = {
  change: Change;
  back?: boolean;
  started?: boolean;
  /** Of an edit: cells an Undo or a Redo before it left to it, with what the file has there. Refused, the edit leaves them to be written. */
  left?: Map<string, Cell | null>;
};

/** What the page gives: its sheet, how to change it, and where to say something. */
export type UndoPage = {
  sheet: () => { cells: Cells; moves: Moves } | undefined;
  commands: Statewire.CommandsProxy<Commands>;
  /** Says a sentence to the person, and makes one of a refusal. */
  say: (problem: string) => void;
  failed: (e: unknown) => string;
  select: (range: Range) => void;
  /** The lists or the presses waiting changed. */
  changed: () => void;
};

type CellsStep = Extract<Step, { kind: "cells" }>;

export class Undo {
  #undos: Change[] = [];
  #redos: Change[] = [];
  /** The presses still to be answered, in order. */
  #waiting: Press[] = [];
  #turns: Promise<unknown> = Promise.resolve();
  readonly #page: () => UndoPage;

  constructor(page: () => UndoPage) {
    this.#page = page;
  }

  /** Whether a press is still to be answered. */
  get busy() {
    return this.#waiting.length > 0;
  }
  get canUndo() {
    return this.#ahead().undos.length > 0;
  }
  get canRedo() {
    return this.#ahead().redos.length > 0;
  }

  /**
   * The lists as they will be if everything unanswered goes through, and what those presses leave in their cells.
   * An edit whose cells the presses before it leave as it wants them is no step.
   */
  #ahead() {
    const undos = [...this.#undos];
    let redos = [...this.#redos];
    const cells = new Map<string, { cell: Cell | null; by: Press }>();
    /** What the edits still unanswered stand on. A step has what the page showed, until what was pressed before it is answered. */
    const on = new Map<Change, Snapshot>();
    for (const press of this.#waiting) {
      const { change, back } = press;
      const step = this.#cellsOf(change);
      if (back === undefined) {
        const before = Object.fromEntries(Object.keys(step?.before ?? {}).map((at) => [at, cells.has(at) ? cells.get(at)!.cell : step!.before[at]!]));
        if (step && Object.keys(before).every((at) => sameCell(before[at], step.after[at]))) continue;
        on.set(change, before);
        undos.push(change);
        redos = [];
      } else {
        const [from, to] = back ? [undos, redos] : [redos, undos];
        if (from.at(-1) !== change) continue;
        from.pop();
        if (!change.sort) to.push(change);
      }
      const left = back ? (on.get(change) ?? step?.before) : step?.after;
      for (const [at, cell] of Object.entries(step ? left! : {})) cells.set(at, { cell, by: press });
    }
    return { undos, redos, cells };
  }

  /** Tells of a cell whether an Undo or a Redo that waits is going to change it: it still shows what was there. */
  waitsOn(): (at: string) => boolean {
    const { cells } = this.#ahead();
    return (at) => {
      const by = cells.get(at)?.by;
      return by?.back !== undefined && !by.started;
    };
  }

  /** Cells changed: `sent` is the file's answer to it, already on its way. */
  cells(step: CellsStep, sent: Promise<unknown>) {
    sent.catch(() => undefined);
    const press: Press = { change: { step } };
    this.#inTurn(press, async () => {
      try {
        await sent;
      } catch (e) {
        await this.#refused(press);
        throw e;
      }
      const { before, after } = press.change.step as CellsStep;
      // An Undo it waited behind left these cells as it wrote them: it changed nothing.
      if (Object.keys(before).some((key) => !sameCell(before[key], after[key]))) this.#did(press.change);
    });
  }

  /** Rows inserted, deleted or sorted: `send` asks the file, whose answer makes the step. */
  rows(send: () => Promise<Step>, sort = false) {
    const change: Change = { sort };
    this.#inTurn({ change }, async () => {
      change.step = await send();
      this.#did(change);
    });
  }

  #did(change: Change) {
    this.#undos.push(change);
    if (this.#undos.length > UNDO_STEPS) this.#undos.shift();
    this.#redos = [];
  }

  /** Undo (`back`) or Redo. */
  replay(back: boolean) {
    const { undos, redos } = this.#ahead();
    const change = (back ? undos : redos).at(-1);
    if (!change) return;
    const press: Press = { change, back };
    this.#inTurn(press, () => this.#replay(press, back));
  }

  async #replay(press: Press, back: boolean) {
    const { change } = press;
    const [from, to] = back ? [this.#undos, this.#redos] : [this.#redos, this.#undos];
    const page = this.#page();
    const sheet = page.sheet();
    if (from.at(-1) !== change || !change.step || !sheet) return;
    const plan = replaying(change.step, back, sheet, (at) => !!this.#over(press, at));
    if ("problem" in plan) {
      // Nothing of the step is left to replay, now or later.
      from.pop();
      return page.say(plan.problem);
    }
    if (plan.select) page.select(plan.select);
    let next: Step | undefined;
    try {
      next = await plan.run(page.commands);
    } catch (e) {
      for (const [at, { was, now }] of plan.cells ?? []) this.#under(press, at, now, was);
      // A sort or a row move that the file refuses because of what happened since will be refused every time: the step
      // goes, so the ones under it can still be reached. Any other refusal may pass, and the step stays.
      const code = e instanceof StatewireSendError && e.failure.fate === "rejected" ? e.failure.code : undefined;
      if (change.step.kind === "cells" || (code !== "changed" && code !== "moved")) throw e;
      from.pop();
      return page.say(`${page.failed(e)} That step is off your ${back ? "undo" : "redo"} list; the ones before it are still there.`);
    }
    for (const [at, { was, now, left }] of plan.cells ?? []) if (left) this.#under(press, at, was, now, was);
    from.pop();
    if (!next) return;
    change.step = next;
    to.push(change);
  }

  /** The file refused an edit: the next one on its cells stands on what was there before it, and what was left to it is written now. */
  async #refused(press: Press) {
    const page = this.#page();
    const sheet = page.sheet();
    if (!sheet) return;
    const step = this.#cellsOf(press.change);
    if (!step) return;
    const changes: Changes = {};
    for (const at of Object.keys(step.before)) {
      const has = press.left?.get(at);
      const over = this.#under(press, at, step.after[at] ?? null, step.before[at] ?? null, has);
      if (has !== undefined && !over && sameCell(sheet.cells[at], has)) changes[at] = asChange(step.before[at] ?? undefined);
    }
    if (!Object.keys(changes).length) return;
    // Somebody else's edit there meanwhile stays. The person hears why their own was refused, not of this.
    const expected = Object.fromEntries(Object.keys(changes).map((at) => [at, press.left!.get(at)!]));
    await page.commands.write(changes, expected, sheet.moves.n).catch(() => undefined);
  }

  /** The first edit pressed after `press`, not answered yet, that changes the cell at `at`. */
  #over(press: Press, at: string): Press | undefined {
    return this.#waiting.slice(this.#waiting.indexOf(press) + 1).find((p) => p.back === undefined && Object.hasOwn(this.#cellsOf(p.change)?.before ?? {}, at));
  }

  /** The edit over `press` in the cell at `at` stood on `was`, and it turns out to be `now`. `left`: what the file has there, when that edit alone covers it. */
  #under(press: Press, at: string, was: Cell | null, now: Cell | null, left?: Cell | null): Press | undefined {
    const over = this.#over(press, at);
    const step = over && this.#cellsOf(over.change);
    if (!step) return undefined;
    // Typed when the page had heard of the refusal, it saw what the file has.
    if (sameCell(step.before[at], was) || (left !== undefined && sameCell(step.before[at], left))) step.before[at] = now;
    over.change.step = step;
    if (left !== undefined && !over.left?.has(at)) (over.left ??= new Map()).set(at, left);
    return over;
  }

  /** A change of cells at the addresses they have now; undefined for any other, and for one whose rows moved too often. */
  #cellsOf({ step }: Change): CellsStep | undefined {
    const sheet = this.#page().sheet();
    if (step?.kind !== "cells" || !sheet) return undefined;
    const known = this.#rebased.get(step);
    if (known?.n === sheet.moves.n) return known.now;
    const now = rebased(step, sheet.moves);
    this.#rebased.set(step, { n: sheet.moves.n, now });
    return now;
  }
  /** What #cellsOf made of a step last: it is asked for each cell of a paste. */
  #rebased = new WeakMap<Step, { n: number; now?: CellsStep }>();

  /** Runs `work` once everything pressed before it is answered. */
  #inTurn(press: Press, work: () => Promise<unknown>) {
    this.#waiting.push(press);
    this.#turns = this.#turns
      .then(() => {
        press.started = true;
        return work();
      })
      .catch((e: unknown) => this.#page().say(this.#page().failed(e)))
      .finally(() => {
        this.#waiting = this.#waiting.filter((p) => p !== press);
        this.#page().changed();
      });
    this.#page().changed();
  }
}
