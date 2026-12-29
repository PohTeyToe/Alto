// Words on the board: inline editing, merging concurrent edits (alto-ui/lay), coalescing typing into one step of undo,
// and fitting an item's height to its words.
import type { Toast } from "alto-ui/kit";
import { lay } from "alto-ui/lay";
import { rebase } from "alto-ui/rebase";
import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { Item, Patch, Settings } from "../shared/board";
import type { ById, Pt } from "../shared/geometry";
import type { Changed, Send, Step } from "./board";
import type { Drawing } from "./draw";
import { resumeAt, type OnText, type Wordy } from "./items";
import { newId, type Op } from "./ops";

const R = (n: number) => Math.round(n * 100) / 100;
export const hasWords = (item: Item): item is Wordy => item.kind === "shape" || item.kind === "note" || item.kind === "text";

function useEvent<A extends unknown[], T>(fn: (...args: A) => T): (...args: A) => T {
  const latest = useRef(fn);
  latest.current = fn;
  return useCallback((...args: A) => latest.current(...args), []);
}

export function useBoardWords({
  real,
  canEdit,
  send,
  look,
  root,
  steps,
  touched,
  gesture,
  preview,
  drawingParts,
  run,
  top,
  full,
  setDraft,
  setSel,
  setToasts,
  movingOut,
  begun,
}: {
  real: ById;
  canEdit: boolean;
  send: Send;
  look: Pick<Settings, "textSize" | "font">;
  root: RefObject<HTMLDivElement | null>;
  steps: RefObject<Step[]>;
  touched: RefObject<Set<string>>;
  gesture: RefObject<unknown>;
  preview: ReadonlyMap<string, Patch> | undefined;
  drawingParts: Drawing["parts"];
  run: (op: Op, record?: boolean, before?: ById, onChanged?: Changed) => Promise<boolean>;
  top: () => number;
  full: (adding?: number) => boolean;
  setDraft: (item: Item | undefined) => void;
  setSel: (ids: string[]) => void;
  setToasts: (toasts: Toast[]) => void;
  movingOut?: () => boolean;
  begun?: () => boolean;
}) {
  const [editing, setEditing] = useState<string>();

  /** Puts words on the board at `p`, ready to be written. */
  function addWords(p: Pt) {
    if (full()) return;
    const item: Item = { id: newId(), kind: "text", x: R(p.x), y: R(p.y - look.textSize * 0.7 - 4), w: 240, h: Math.round(look.textSize * 1.4) + 8, rot: 0, z: top() + 1, text: "", size: look.textSize, font: look.font, bold: false, italic: false, align: "left", color: "auto" };
    setDraft(item);
    run({ add: [item] });
    setSel([item.id]);
    setEditing(item.id);
  }
  /**
   * The words being written, from when they were first given to the board until the caret leaves them. `text`, `h`: what the
   * item had before them, or what someone else gave it since; `set`: what this page gave it last; `step`: the one step of
   * undo for all of it.
   */
  const typing = useRef<{ id: string; text: string; h: number; set?: { text: string; h: number }; step?: Step }>(undefined);
  /** The items words were written in here, as they last were, and the new one of each that somebody removed meanwhile. */
  const wrote = useRef(new Map<string, { item: Wordy; instead?: string }>());
  useLayoutEffect(() => {
    const item = editing && real.get(editing);
    if (item && hasWords(item)) wrote.current.set(item.id, { item });
  }, [editing, real]);
  /** The words written in an item that somebody removed meanwhile, or that has no room for what each of two wrote, go in a new one. `resume`: where the caret was in them, to go on there. */
  const keepWords = useEvent((id: string, text: string, from: string, resume?: number) => {
    const was = wrote.current.get(id);
    if (!was || !text.trim()) return Promise.resolve(true);
    if (was.instead) return run({ change: [{ id: was.instead, text }], was: { [was.instead]: from } }, false);
    const gone = !real.has(id);
    const by = gone ? 0 : 24;
    const { group: _, lock: __, ...item } = was.item;
    const next = { ...item, id: newId(), text, x: was.item.x + by, y: was.item.y + by, z: top() + 1 } as Wordy;
    if (gone) was.instead = next.id;
    if (resume !== undefined) {
      resumeAt.set(next.id, resume);
      setSel([next.id]);
      setEditing(next.id);
    }
    setToasts([{ id: Date.now(), text: gone ? "Someone removed that while you wrote in it. Your words are in a new one." : "There is no room there for what each of you wrote. Yours is in a new one." }]);
    return run({ add: [next] });
  });
  /** What was written in an item (Given): text the caret left with no words goes. */
  const onText = useEvent<Parameters<OnText>, ReturnType<OnText>>(async (id, typed, need, how, from, caret) => {
    if (how === "left") {
      setEditing(undefined);
      root.current?.focus({ preventScroll: true });
    }
    if (how === "pause" && movingOut?.()) return false;
    const item = real.get(id) as Wordy | undefined;
    const now = typing.current?.id === id ? typing.current : { id, text: "", h: 0 };
    typing.current = how === "left" ? undefined : now;
    if (!item) return typed === undefined ? true : keepWords(id, typed, from, how === "left" ? undefined : caret);
    if (!hasWords(item)) return true;
    // What someone else wrote in it since is in what it had before, too, or undo would take their words as well.
    if (item.text !== now.set?.text) {
      const before = now.set && rebase(now.set.text, item.text, now.text);
      now.text = !before || before.lost ? item.text : before.text;
    }
    if (item.h !== now.set?.h) now.h = item.h;
    const laid = typed === undefined ? { text: item.text, below: undefined } : lay(from, typed, item.text);
    const { text } = laid;
    if (item.kind === "text" && !text.trim()) {
      if (now.step) steps.current = steps.current.filter((step) => step !== now.step);
      return run({ remove: [id] }, !!now.text, new Map(real).set(id, { ...item, text: now.text, h: now.h }));
    }
    const h = item.kind === "shape" ? item.h : Math.max(now.h, need);
    const recorded = !!now.step && steps.current.includes(now.step);
    if (recorded) {
      // Only what the typing changed: a size or words someone else gave it since stay, undone or done again.
      const put = (to: { text: string; h: number }, from: string) => ({ change: [{ id, ...(text !== now.text ? { text: to.text } : {}), ...(h !== now.h ? { h: to.h } : {}) }], was: { [id]: from } });
      now.step!.undo = put(now, text);
      now.step!.redo = put({ text, h }, now.text);
      // All of it is someone else's by now: nothing to undo.
      if (text === now.text && h === now.h) steps.current = steps.current.filter((step) => step !== now.step);
    }
    if (text === item.text && h === item.h) return true;
    const op = { change: [{ id, ...(text !== item.text ? { text } : {}), ...(h !== item.h ? { h } : {}) }], was: { [id]: item.text } };
    now.set = { text, h };
    // The first words here, and somebody else's stand above them already: on this page, or as the file says.
    let below = !!laid.below;
    const changed: Changed = (ids, under) => {
      if (under?.includes(id)) below = true;
      if (typed !== undefined && text !== item.text && ids && !ids.includes(id)) void keepWords(id, typed, from);
    };
    const took = run(op, !recorded, real, changed);
    if (!recorded) now.step = steps.current.at(-1);
    return (await took) && (below ? "below" : true);
  });
  /**
   * An item's words came to another height than it has: a text is as tall as its words, a note at least. It grows on
   * any page that can write, and comes down only on the one that changed it, so two pages that measure a pixel apart
   * never take turns.
   */
  const onFit = useEvent((item: Item, need: number) => {
    // Not one that is being drawn, that anyone has in hand, or that is on its way (Stage): only as the board has it.
    if (!canEdit || gesture.current || preview || drawingParts.has(item.id) || real.get(item.id) !== item) return;
    if (Math.abs(need - item.h) < 1 || begun?.() === false) return;
    if (need > item.h || (item.kind === "text" && touched.current.has(item.id))) send.change([{ id: item.id, h: need }]).catch(() => {});
  });

  return { editing, setEditing, addWords, onText, onFit };
}
