import { lay } from "alto-ui/lay";
import { apply, sawIn } from "./apply";
import { placementIn } from "./commands";
import { worldMatrix } from "./geometry";
import type { Doc, Op, SceneNode } from "./types";

/** Most undo steps kept. */
const HISTORY_LIMIT = 200;

/**
 * An op undo runs. `keepPlace`: it moves a layer back to the parent it had, and the move it undoes (Group, say) kept the
 * layer where it was on screen; undone, it keeps the layer where it is by then, so a move someone made since stays.
 */
type UndoOp = Op & { keepPlace?: true };

/** Both stacks hold inverse op batches; the last entry runs next. */
export interface History {
  undo: UndoOp[][];
  redo: UndoOp[][];
}

export const emptyHistory: History = { undo: [], redo: [] };

/** Records the inverse of a committed batch and clears redo. */
export function record(history: History, inverse: Op[]): History {
  if (inverse.length === 0) return history;
  return { undo: [...history.undo, inverse].slice(-HISTORY_LIMIT), redo: [] };
}

/**
 * As record, for a text layer `id` written on in one go (a save took `before` to `after`): all of it is the one step its
 * first words made. What somebody else did to it since the last save stays when that step is undone.
 */
export function recordText(history: History, inverse: Op[], id: string, before: Doc, after: Doc): History {
  const last = history.undo.at(-1);
  const [was, now] = [before.nodes[id], after.nodes[id]];
  if (!was || !("content" in was) || (now && !("content" in now)) || !last?.some((op) => "id" in op && op.id === id && (op.type === "delete" || (op.type === "set" && op.was !== undefined)))) return record(history, inverse);
  /** What this save changed besides the words, as it was: the step's own is older, and stays. */
  const older = new Map(inverse.flatMap((op) => (op.type === "set" ? [[op.id, op.props] as const] : [])));
  /** Emptied, the layer is gone: undone, it comes back with its first words. */
  const back = now ? undefined : inverse.find((op) => op.type === "create" && op.node.id === id);
  const step = last.flatMap((op): UndoOp[] => {
    if (!("id" in op) || op.id !== id) {
      if (op.type !== "set" || !older.has(op.id)) return [op];
      const props = older.get(op.id);
      older.delete(op.id);
      return [{ ...op, props: { ...props, ...op.props } }];
    }
    // Made in this edit, and gone with it: nothing to bring back.
    if (op.type === "delete") return !now ? [] : [op.saw === sawIn(was) ? { ...op, saw: sawIn(now) } : op];
    if (op.type !== "set" || op.was === undefined || typeof op.props.content !== "string") return [op];
    const props = { ...older.get(id), ...op.props, content: lay(op.was, was.content, op.props.content).text };
    if (!now) return back?.type === "create" ? [{ ...back, node: { ...back.node, ...props } as SceneNode }] : [op];
    return [{ ...op, props, was: now.content }];
  });
  older.delete(id);
  const more = inverse.filter((op) => op.type === "set" && older.has(op.id));
  return { undo: [...history.undo.slice(0, -1), [...step, ...more]], redo: [] };
}

/** `history` as an edit written in several saves ends: without what its last step no longer changes on `doc`. One that ended as it began leaves none. */
export function settled(history: History, doc: Doc): History {
  const last = history.undo.at(-1);
  if (!last) return history;
  const step = last.filter((op) => {
    const node = op.type === "set" ? (doc.nodes[op.id] as unknown as Record<string, unknown> | undefined) : undefined;
    if (op.type !== "set") return true;
    // On a layer that is gone it only says where that stood, for a step that brings it back.
    if (!node) return last.some((other) => other.type === "create" && other.node.id === op.id);
    return Object.entries(op.props).some(([key, value]) => !Object.is(node[key], value));
  });
  if (step.length && step.length === last.length) return history;
  return { ...history, undo: [...history.undo.slice(0, -1), ...(step.length ? [step] : [])] };
}

/** `inverse` (of a batch that took `before` to `after`) with each move to another parent that kept its layer in place marked so. */
export function keepingPlace(before: Doc, after: Doc, inverse: Op[]): UndoOp[] {
  return inverse.map((op) => {
    if (op.type !== "set" || op.props.parentId === undefined) return op;
    const [was, now] = [before.nodes[op.id], after.nodes[op.id]];
    if (!was || !now) return op;
    const [a, b] = [worldMatrix(before, was), worldMatrix(after, now)];
    return a.every((v, i) => Math.abs(v - (b[i] as number)) < 1e-6) ? { ...op, keepPlace: true } : op;
  });
}

/** `batch` as it runs on `doc`: each op marked keepPlace with the x, y and rotation that keep its layer in place. */
function placed(doc: Doc, batch: UndoOp[]): Op[] {
  if (!batch.some((op) => op.keepPlace)) return batch;
  let current = doc;
  return batch.map((op) => {
    let run: Op = op;
    if (op.type === "set" && op.keepPlace) {
      const { keepPlace: _, ...rest } = op;
      const node = current.nodes[op.id];
      run = node ? { ...rest, props: { ...rest.props, ...placementIn(current, node, op.props.parentId ?? null) } } : rest;
    }
    current = apply(current, [run]).doc;
    return run;
  });
}

interface Step {
  doc: Doc;
  history: History;
  /** The ops that ran, for sending to peers. */
  ops: Op[];
}

export function undo(doc: Doc, history: History): Step | undefined {
  const marked = history.undo.at(-1);
  if (!marked) return undefined;
  const batch = placed(doc, marked);
  const result = apply(doc, batch);
  const inverse = keepingPlace(doc, result.doc, result.inverse);
  return { doc: result.doc, ops: batch, history: { undo: history.undo.slice(0, -1), redo: [...history.redo, inverse] } };
}

export function redo(doc: Doc, history: History): Step | undefined {
  const marked = history.redo.at(-1);
  if (!marked) return undefined;
  const batch = placed(doc, marked);
  const result = apply(doc, batch);
  const inverse = keepingPlace(doc, result.doc, result.inverse);
  return { doc: result.doc, ops: batch, history: { undo: [...history.undo, inverse], redo: history.redo.slice(0, -1) } };
}
