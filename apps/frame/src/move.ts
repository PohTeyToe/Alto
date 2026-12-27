// A design made on this device, moved into its file's LiveWorker once Alto moved the file to the person's host
// (main.tsx). This origin's IndexedDB is only a cache (Safari wipes it at every quit), so the
// design goes to the file and then leaves here.
import type { MoveIn, MoveWords, Part } from "alto-ui/move-in";
import { parseDoc } from "./model";
import type { Op, SceneNode, Viewport } from "./model/types";

/** The most ops, and about the most bytes, one batch sends: the file takes at most 2000 ops and 1 MB in a request. */
const BATCH_OPS = 2000;
const BATCH_BYTES = 512 * 1024;

/** The design this device kept, its nodes parents first (a node goes in after the frame or group it is inside). */
export function designToMove(json: string): { nodes: SceneNode[]; viewport: Viewport } | undefined {
  const parsed = parseDoc(json);
  if (!parsed.ok) return undefined;
  const byId = parsed.value.nodes;
  const depth = new Map<string, number>();
  const depthOf = (node: SceneNode): number => {
    let d = 0;
    for (let at = node.parentId; at !== null && d <= Object.keys(byId).length; at = byId[at]?.parentId ?? null) d++;
    return d;
  };
  for (const node of Object.values(byId)) depth.set(node.id, depthOf(node));
  return { nodes: Object.values(byId).sort((a, b) => depth.get(a.id)! - depth.get(b.id)!), viewport: parsed.value.viewport };
}

/** `nodes` as batches of create ops, each within what the file takes in one request. */
export function createBatches(nodes: readonly SceneNode[]): Op[][] {
  const batches: Op[][] = [];
  let batch: Op[] = [];
  let bytes = 0;
  for (const node of nodes) {
    const size = JSON.stringify(node).length + 32;
    if (batch.length && (batch.length >= BATCH_OPS || bytes + size > BATCH_BYTES)) {
      batches.push(batch);
      batch = [];
      bytes = 0;
    }
    batch.push({ type: "create", node });
    bytes += size;
  }
  if (batch.length) batches.push(batch);
  return batches;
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
  const add = (parts: Part[]) => {
    const here = new Set(parts.map((p) => p.id));
    return apply(nodes(parts).map((node) => ({ type: "create", node: node.parentId !== null && !here.has(node.parentId) && !(node.parentId in file()) ? { ...node, parentId: null } : node })));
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
    copy: ({ what }, id) => {
      const node = what as SceneNode;
      const copy = { ...node, id: id.padStart(16, "0"), x: node.x + 16, y: node.y + 16 };
      return { id: copy.id, what: copy };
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
