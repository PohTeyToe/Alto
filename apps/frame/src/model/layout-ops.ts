import { invert, parentMatrix, rectCenter, transformVector, unionRects, worldBounds } from "../../shared/model/geometry";
import { topLevelIds } from "../../shared/model/tree";
import type { Doc, Op, SceneNode } from "../../shared/model/types";

/** Moves nodes by a world-space delta. Locked nodes stay put. */
export function moveOps(doc: Doc, ids: readonly string[], dx: number, dy: number): Op[] {
  return topLevelIds(doc, ids).flatMap((id): Op[] => {
    const node = doc.nodes[id];
    if (!node || node.locked) return [];
    const v = transformVector(invert(parentMatrix(doc, node)), { x: dx, y: dy });
    return [{ type: "set", id, props: { x: node.x + v.x, y: node.y + v.y } }];
  });
}

export type AlignMode = "left" | "center" | "right" | "top" | "middle" | "bottom";

/** Aligns nodes to their combined bounds, or a single node to its parent frame. */
export function alignOps(doc: Doc, ids: readonly string[], mode: AlignMode): Op[] {
  const nodes = topLevelIds(doc, ids).map((id) => doc.nodes[id] as SceneNode);
  const first = nodes[0];
  if (!first) return [];
  const parent = first.parentId ? doc.nodes[first.parentId] : undefined;
  const target = nodes.length === 1 ? (parent ? worldBounds(doc, parent) : undefined) : unionRects(nodes.map((n) => worldBounds(doc, n)));
  if (!target) return [];
  return nodes.flatMap((node) => {
    const b = worldBounds(doc, node);
    const dx = mode === "left" ? target.x - b.x : mode === "center" ? rectCenter(target).x - rectCenter(b).x : mode === "right" ? target.x + target.width - b.x - b.width : 0;
    const dy = mode === "top" ? target.y - b.y : mode === "middle" ? rectCenter(target).y - rectCenter(b).y : mode === "bottom" ? target.y + target.height - b.y - b.height : 0;
    return dx || dy ? moveOps(doc, [node.id], dx, dy) : [];
  });
}

/** Spaces three or more nodes evenly between the outermost two. */
export function distributeOps(doc: Doc, ids: readonly string[], axis: "horizontal" | "vertical"): Op[] {
  const horizontal = axis === "horizontal";
  const items = topLevelIds(doc, ids)
    .map((id) => ({ id, b: worldBounds(doc, doc.nodes[id] as SceneNode) }))
    .map(({ id, b }) => ({ id, start: horizontal ? b.x : b.y, size: horizontal ? b.width : b.height }))
    .sort((a, b) => a.start - b.start);
  const first = items[0];
  const last = items.at(-1);
  if (items.length < 3 || !first || !last) return [];
  const span = last.start + last.size - first.start;
  const gap = (span - items.reduce((sum, item) => sum + item.size, 0)) / (items.length - 1);
  let cursor = first.start;
  return items.flatMap((item) => {
    const delta = cursor - item.start;
    cursor += item.size + gap;
    if (Math.abs(delta) < 1e-9) return [];
    return moveOps(doc, [item.id], horizontal ? delta : 0, horizontal ? 0 : delta);
  });
}
