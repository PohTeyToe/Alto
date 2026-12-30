import { useEffect, useLayoutEffect, useRef } from "react";
import type { Statewire } from "statewire";
import type { Commands } from "../backend/src/host";
import { MAX_ROWS, movesSince, pointAfter, rowAfter, type Moves, type Range } from "../shared/sheet";
import type { Step } from "./history";

const ROWS_WAIT = 5000;
type RowStep = Extract<Step, { kind: "insert" | "delete" }>;
type Move = { col: number; done?: RowStep };
type Grid<Action> = {
  moves: Moves;
  commands: Statewire.CommandsProxy<Commands>;
  selectRange: (g: Range) => void;
  setProblem: (problem: string) => void;
  redraw: () => void;
  handle: (action: Action) => void;
  focus: () => void;
};

export function useRowMoves<Action>({ moves, commands, selectRange, setProblem, redraw, handle, focus }: Grid<Action>) {
  const moving = useRef<Move>(undefined);
  const drawn = useRef(moves);
  const waitlist = useRef<Action[]>([]);
  const handling = useRef(false);
  const placed = useRef(false);
  const dropped = useRef(false);

  const waits = () => !handling.current && (!!moving.current || waitlist.current.length > 0);
  function hold(action: Action) {
    if (!waits()) return false;
    waitlist.current.push(action);
    return true;
  }

  function sendRows(at: number, count: number, col: number) {
    const held: Move = { col };
    moving.current = held;
    const late = setTimeout(() => {
      if (moving.current !== held) return;
      moving.current = undefined;
      if (waitlist.current.splice(0).length) setProblem(`The file hasn't answered for ${ROWS_WAIT / 1000} seconds, so what you did after moving the rows wasn't done. Do it again once the rows have moved.`);
      redraw();
    }, ROWS_WAIT);

    function landed(step: RowStep) {
      clearTimeout(late);
      if (moving.current === held) {
        held.done = step;
        placeMove();
      }
      return step;
    }

    function refused(e: unknown): never {
      clearTimeout(late);
      if (moving.current === held) {
        moving.current = undefined;
        dropped.current = waitlist.current.splice(0).length > 0;
      }
      redraw();
      throw e;
    }

    return count > 0
      ? commands.insertRows(at + 1, count, moves.n).then((done) => landed({ kind: "insert", row: done.row, count, n: done.moves }), refused)
      : commands.deleteRows(at + 1, -count, moves.n).then((done) => landed({ kind: "delete", row: done.row, count: -count, gone: done.gone, mend: done.mend, n: done.moves }), refused);
  }

  // The command answer and the draw that follows the new rows can arrive in either order.
  useLayoutEffect(() => {
    drawn.current = moves;
    placeMove();
  }, [moves.n]);

  function placeMove() {
    const held = moving.current;
    if (!held?.done || drawn.current.n < held.done.n) return;
    moving.current = undefined;
    const { col, done } = held;
    const since = movesSince(drawn.current, done.n) ?? [];
    const top = done.kind === "insert" ? rowAfter(done.row - 1, since) : pointAfter(done.row - 1, since);
    if (top !== undefined) {
      const r = Math.min(top, MAX_ROWS - 1);
      selectRange({ r1: r, c1: col, r2: done.kind === "insert" ? Math.min(r + done.count - 1, MAX_ROWS - 1) : r, c2: col });
    }
    placed.current = true;
    redraw();
  }

  // Each action needs the selection and edit left by the preceding draw. Another move pauses the list again.
  useEffect(() => {
    if (placed.current) {
      placed.current = false;
      return waitlist.current.length ? redraw() : undefined;
    }
    if (!waitlist.current.length || moving.current) return;
    const action = waitlist.current.shift()!;
    handling.current = true;
    try {
      handle(action);
    } finally {
      handling.current = false;
    }
    if (!waitlist.current.length && !moving.current) focus();
    redraw();
  });

  return { waits, hold, sendRows, dropped };
}
