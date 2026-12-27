// A design made on this device, moved into its file's LiveWorker once Alto moved the file to the person's host
// (main.tsx). This origin's IndexedDB is only a cache (Safari wipes it at every quit), so the
// design goes to the file and then leaves here.
import { markOf, type MoveIn, type MoveWords, type Part } from "alto-ui/move-in";
import { parseDoc } from "./model";
import type { Op, SceneNode, Viewport } from "./model/types";

/** The most ops, and about the most bytes, one batch sends: the file takes at most 2000 ops and 1 MB in a request. */
const BATCH_OPS = 2000;
const BATCH_BYTES = 512 * 1024;

/** The design this device kept, each node followed by all that is inside it (a node goes in after the frame or group it is inside). */
export function designToMove(json: string): { nodes: SceneNode[]; viewport: Viewport } | undefined {
  const parsed = parseDoc(json);
  if (!parsed.ok) return undefined;
  const inside = new Map<string | null, SceneNode[]>();
  for (const node of Object.values(parsed.value.nodes)) (inside.get(node.parentId) ?? inside.set(node.parentId, []).get(node.parentId)!).push(node);
  const nodes: SceneNode[] = [];
  const waiting = [...(inside.get(null) ?? [])].reverse();
  for (let node = waiting.pop(); node; node = waiting.pop()) {
    nodes.push(node);
    waiting.push(...[...(inside.get(node.id) ?? [])].reverse());
  }
  return { nodes, viewport: parsed.value.viewport };
}

/**
 * `nodes` (designToMove's order) as batches of create ops, each within what the file takes in one request. A group goes
 * whole, with all that is inside it: the file fits its box to what is in it at the end of each batch, and takes away one
 * with nothing in it (transact). Only one too large for a request is cut, after something that isn't a group.
 */
export function createBatches(nodes: readonly SceneNode[]): Op[][] {
  const batches: SceneNode[][] = [];
  /** The outermost group each node is in, or is. */
  const groups = new Map<string, string>();
  const sizes = new Map<string, number>();
  let batch: SceneNode[] = [];
  let bytes = 0;
  for (const node of nodes) {
    const group = (node.parentId === null ? undefined : groups.get(node.parentId)) ?? (node.type === "group" ? node.id : undefined);
    if (group) groups.set(node.id, group);
    const size = JSON.stringify(node).length + 32;
    sizes.set(node.id, size);
    if (batch.length && (batch.length >= BATCH_OPS || bytes + size > BATCH_BYTES)) {
      let end = group ? batch.findIndex((n) => n.id === group) : -1;
      if (end < 1) end = batch.length;
      if (end === batch.length) while (end > 1 && batch[end - 1]!.type === "group") end--;
      batches.push(batch.slice(0, end));
      batch = batch.slice(end);
      bytes = batch.reduce((sum, n) => sum + sizes.get(n.id)!, 0);
    }
    batch.push(node);
    bytes += size;
  }
  if (batch.length) batches.push(batch);
  return batches.map((all) => all.map((node) => ({ type: "create", node })));
}

/** A design this device kept for the file before it moved to a host, and how to delete it here once moved. */
export type Kept = { id: string; json: string; done: () => Promise<unknown> };

/**
 * How it moves into the file `to` (alto-ui/move-in): the nodes the file doesn't have yet, a batch at a time, through the
 * file's own `apply`, and first the viewport, which this device keeps (`look`).
 */
export function moveOf({ id, json, done }: Kept, to: string, file: () => Readonly<Record<string, SceneNode>>, apply: (ops: Op[]) => Promise<unknown>, look: (viewport: Viewport) => Promise<unknown>): MoveIn {
  const design = designToMove(json);
  const nodes = (parts: Part[]) => parts.map((p) => p.what as SceneNode);
  // One inside a frame somebody deleted there meanwhile stands on its own, or the file would refuse it.
  const add = async (parts: Part[]) => {
    const here = new Set(parts.map((p) => p.id));
    const placed = nodes(parts).map((node) => (node.parentId !== null && !here.has(node.parentId) && !(node.parentId in file()) ? { ...node, parentId: null } : node));
    for (const batch of createBatches(placed)) await apply(batch);
  };
  return {
    key: `frame:${id}`,
    to,
    read: () => (design ? { parts: design.nodes.map((node) => ({ id: node.id, what: node })), own: design.viewport } : { parts: [{ id: "design", what: json }] }),
    cant: () => (design ? undefined : { text: "A design you made signed out is only on this device", detail: "It can't be read, so it can't go into this file." }),
    empty: () => !Object.keys(file()).length,
    there: (node) => file()[node],
    whole: true,
    next: (left) => left.slice(0, createBatches(nodes(left))[0]!.length),
    add,
    copy: (root, id, _copied, all) => {
      const ids = new Map<string, string>();
      return all.flatMap(({ id: of, what }) => {
        const node = what as SceneNode;
        const parent = node.parentId === null ? undefined : ids.get(node.parentId);
        if (of !== root.id && !parent) return [];
        const copy = (of === root.id ? id : markOf([id, of, node])).padStart(16, "0");
        ids.set(of, copy);
        // Beside the one there, and right over it.
        return [{ of, part: { id: copy, what: { ...node, id: copy, ...(parent ? { parentId: parent } : { x: node.x + 16, y: node.y + 16, index: `${node.index}V` }) } } }];
      });
    },
    addOwn: (viewport) => look(viewport as Viewport),
    drop: done,
  };
}

export const MOVE_WORDS: MoveWords = {
  moving: "Moving your design from this device…",
  parts: (n) => `${n} ${n === 1 ? "layer" : "layers"}`,
  own: "A design you made signed out",
  file: "this design",
  elsewhere: { text: "Part of a design you made signed out may still be only on this device", detail: "To finish, open the design it was moving into in this browser." },
};
