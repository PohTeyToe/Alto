// Undo and Redo: what this person did since the page opened, each step with the way back. The file keeps what is there,
// not the steps, so a step goes back by a command like any other, and leaves alone what somebody else has changed since:
// part by part, so that what nobody touched still goes back.
import { useMemo, useRef, useState } from "react";

/** A part of what there is: `now` reads it and `to` sets it. */
export type Piece<T> = { now: () => T; to: (is: T) => Promise<unknown> };
/** A part and what it is to be, as the file keeps it: that is what the step is known by afterwards. */
export type Change = Piece<unknown> & { is: unknown };
export const change = <T>(part: Piece<T>, is: T): Change => ({ ...part, is }) as Change;

/** What one step did, part by part. `going`: its way back or forth is sent and not answered yet. */
type Step = { parts: (Piece<unknown> & { before: unknown; after: unknown })[]; going?: boolean };
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const MOST = 200;

/** `does` sends the parts that change, and keeps the step once the file took them. `did`: a step the file took already, by another way: what one part was and is. */
export type History = { does: (changes: Change[]) => Promise<void>; did: <T>(part: Piece<T>, before: T, after: T) => void; undo?: () => void; redo?: () => void; clear: () => void };

/** How a step's way back or forth went: the file took it, the file itself refused it, or it never got there. */
export type Went = "taken" | "refused" | "unsent";

/** `run` sends a command, says why where it couldn't, and answers how it went. `stays`: says that a part of a step was left as it is. */
export function useHistory(run: (work: () => Promise<unknown>) => Promise<Went>, stays: () => void): History {
  /** `made`: counts up with every new step, and when all are forgotten. */
  const steps = useRef({ past: [] as Step[], next: [] as Step[], made: 0 }).current;
  const [, drawn] = useState(0);
  const told = useRef({ run, stays });
  told.current = { run, stays };
  const { past, next } = steps;
  const actions = useMemo(() => {
    const go = (from: "past" | "next") => {
      const to = from === "past" ? "next" : "past";
      // One way at a time: what is on its way the other way is answered first.
      if (steps[to].some((one) => one.going)) return;
      const step = steps[from].findLast((one) => !one.going);
      if (!step) return;
      const [was, will] = from === "past" ? (["after", "before"] as const) : (["before", "after"] as const);
      // A part that somebody else has changed since is theirs now, and no longer of this step.
      const left = step.parts.filter((part) => same(part.now(), part[was]));
      if (left.length < step.parts.length) told.current.stays();
      step.parts = left;
      const out = () => void (steps[from] = steps[from].filter((one) => one !== step));
      if (!left.length) out();
      else {
        const { made } = steps;
        step.going = true;
        // It changes lists once the file took it. One that couldn't be sent is still there to try again; one the file
        // refuses would be refused each time, and is let go, so that the steps under it can be reached.
        void told.current
          .run(() => Promise.all(left.map((part) => part.to(part[will]))))
          .then((went) => {
            step.going = false;
            if (went !== "unsent") out();
            if (went === "taken" && steps.made === made) steps[to] = [...steps[to], step];
            drawn((n) => n + 1);
          });
      }
      drawn((n) => n + 1);
    };
    const made = (parts: Step["parts"]) => {
      steps.made++;
      steps.past = [...steps.past, { parts }].slice(-MOST);
      steps.next = [];
      drawn((n) => n + 1);
    };
    return {
      does: async (changes: Change[]) => {
        const parts = changes.filter(({ now, is }) => !same(now(), is)).map(({ now, to, is }) => ({ now, to, before: now(), after: is }));
        if (!parts.length) return;
        await Promise.all(parts.map((part) => part.to(part.after)));
        made(parts);
      },
      did: <T>(part: Piece<T>, before: T, after: T) => made([{ ...(part as Piece<unknown>), before, after }]),
      clear: () => {
        steps.made++;
        [steps.past, steps.next] = [[], []];
        drawn((n) => n + 1);
      },
      undo: () => go("past"),
      redo: () => go("next"),
    };
  }, [steps]);
  return { ...actions, undo: past.some((one) => !one.going) ? actions.undo : undefined, redo: next.some((one) => !one.going) ? actions.redo : undefined };
}
