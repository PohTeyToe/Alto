import { lay } from "alto-ui/lay";
import { MAX_TEXT } from "./serialize";
import { estimateTextWidth, textHeight } from "./text";
import type { Doc, NodeProps, Op, SceneNode } from "./types";

interface ApplyResult {
  doc: Doc;
  /** Ops that undo this batch, in the order they must run. */
  inverse: Op[];
}

/**
 * The only way a document changes. Pure: returns a new doc and the inverse batch.
 * Ops on ids that don't exist are skipped (a remote peer may have deleted them),
 * so applying the same batch twice or out of order never throws.
 */
export function apply(doc: Doc, ops: readonly Op[]): ApplyResult {
  const nodes = { ...doc.nodes };
  const inverse: Op[] = [];
  for (const sent of ops) {
    let op = sent;
    if (op.type === "create") {
      const prev = nodes[op.node.id];
      nodes[op.node.id] = op.node;
      inverse.push(prev ? { type: "create", node: prev } : { type: "delete", id: op.node.id });
      continue;
    }
    const prev = nodes[op.id];
    if (!prev) continue;
    // A text emptied, and so deleted: what someone else has written in it since stays, in it.
    if (op.type === "delete" && op.was !== undefined && "content" in prev && lay(op.was, "", prev.content).text.trim()) op = { type: "set", id: op.id, props: { content: "" }, was: op.was };
    if (op.type === "delete") {
      delete nodes[op.id];
      inverse.push({ type: "create", node: prev });
      continue;
    }
    const next: Record<string, unknown> = { ...prev };
    const old: Record<string, unknown> = {};
    const props = { ...op.props } as Record<string, unknown>;
    // Too long together: the writer's own stand, as without `was`.
    if (op.was !== undefined && typeof props.content === "string" && "content" in prev) {
      const both = lay(op.was, props.content, prev.content).text;
      if (both.length <= MAX_TEXT && both !== props.content) {
        props.content = both;
        // The op's box was measured for the writer's own words: with somebody else's too it is as high as they are, and about as wide.
        props.height = textHeight(both, prev.fontSize);
        props.width = Math.max(Number(props.width ?? 0), Math.ceil(estimateTextWidth(both, prev.fontSize)));
      }
    }
    for (const [key, value] of Object.entries(props)) {
      const was = (prev as unknown as Record<string, unknown>)[key];
      // Only what changes goes in the inverse: undoing a width change leaves the height someone set after it.
      if (Object.is(was, value)) continue;
      old[key] = was;
      if (value === undefined) delete next[key];
      else next[key] = value;
    }
    if (!Object.keys(old).length) continue;
    nodes[op.id] = next as unknown as SceneNode;
    inverse.push({ type: "set", id: op.id, props: old as NodeProps, ...(typeof old.content === "string" && { was: props.content as string }) });
  }
  inverse.reverse();
  return { doc: { ...doc, nodes }, inverse };
}

/**
 * `ops` with each set cut to the props it changes on `doc`: a shared file's host applies a batch to the file as it is
 * by then, where a prop sent unchanged (the height, beside a new width) would undo someone else's change to it.
 */
export function changesOnly(doc: Doc, ops: readonly Op[]): Op[] {
  const nodes: Record<string, SceneNode | undefined> = { ...doc.nodes };
  return ops.flatMap((op): Op[] => {
    if (op.type === "create") nodes[op.node.id] = op.node;
    else if (op.type === "delete") delete nodes[op.id];
    else {
      const prev = nodes[op.id] as unknown as Record<string, unknown> | undefined;
      if (!prev) return [op];
      const props = Object.fromEntries(Object.entries(op.props).filter(([key, value]) => !Object.is(prev[key], value))) as NodeProps;
      if (!Object.keys(props).length) return [];
      nodes[op.id] = { ...prev, ...props } as unknown as SceneNode;
      return [{ ...op, props }];
    }
    return [op];
  });
}
