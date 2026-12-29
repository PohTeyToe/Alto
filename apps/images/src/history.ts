// Undo and Redo: what this person did since the page opened, each step with the way back. The file keeps what is there,
// not the steps, so a step goes back by a command like any other, and leaves alone what somebody else has changed since.
import { useMemo, useRef, useState } from "react";

/** What one step changed: `now` reads it and `to` sets it. It goes back, or is done again, only while it is as the step left it. */
export type Did<T> = { now: () => T; before: T; after: T; to: (is: T) => Promise<unknown> };
type Step = { back: () => Promise<unknown> | false; again: () => Promise<unknown> | false };
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const MOST = 200;

export type History = { did: <T>(step: Did<T>) => void; undo?: () => void; redo?: () => void; clear: () => void };

/** `run` sends a command and says why where it couldn't. `stays`: says that a step was left as it is. */
export function useHistory(run: (work: () => Promise<unknown>) => Promise<boolean>, stays: () => void): History {
  const steps = useRef({ past: [] as Step[], next: [] as Step[] }).current;
  const [, drawn] = useState(0);
  const told = useRef({ run, stays });
  told.current = { run, stays };
  const { past, next } = steps;
  const actions = useMemo(() => {
    const go = (from: "past" | "next") => {
      const step = steps[from].pop();
      if (!step) return;
      const work = from === "past" ? step.back() : step.again();
      if (work === false) told.current.stays();
      else {
        steps[from === "past" ? "next" : "past"].push(step);
        void told.current.run(() => work);
      }
      drawn((n) => n + 1);
    };
    return {
      did: <T>({ now, before, after, to }: Did<T>) => {
        const step: Step = { back: () => same(now(), after) && to(before), again: () => same(now(), before) && to(after) };
        steps.past = [...steps.past, step].slice(-MOST);
        steps.next = [];
        drawn((n) => n + 1);
      },
      clear: () => {
        [steps.past, steps.next] = [[], []];
        drawn((n) => n + 1);
      },
      undo: () => go("past"),
      redo: () => go("next"),
    };
  }, [steps]);
  return { ...actions, undo: past.length ? actions.undo : undefined, redo: next.length ? actions.redo : undefined };
}
