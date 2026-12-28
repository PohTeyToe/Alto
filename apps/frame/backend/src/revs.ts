// What an agent names a layer by, so that it only replaces or deletes one as it read it (alto-ui/as-seen): its rev, which
// read answers, and which its ops carry.
import { markOf, type Unread } from "alto-ui/as-seen";
import type { NodeProps, Op, SceneNode } from "frame/model";

type Nodes = Readonly<Record<string, SceneNode>>;

/** A layer's own mark, kept as long as the layer is: a changed one is another object. */
const marks = new WeakMap<SceneNode, string>();
/** All a layer is but its place: a move loses nothing, and auto layout and a group's fit move and size layers that nobody touched. */
function ownMark(node: SceneNode): string {
  let mark = marks.get(node);
  if (!mark) {
    const { id: _, parentId: _parent, index: _index, x: _x, y: _y, width: _width, height: _height, rotation: _rotation, ...rest } = node;
    marks.set(node, (mark = markOf(Object.entries(rest).sort(([a], [b]) => (a < b ? -1 : 1)))));
  }
  return mark;
}

/** The layers' revs. A frame's or group's is of everything in it too: with that one, all of it may go. */
export function revsOf(nodes: Nodes): (id: string) => string {
  const inside = new Map<string, string[]>();
  for (const { id, parentId } of Object.values(nodes)) if (parentId !== null) (inside.get(parentId) ?? inside.set(parentId, []).get(parentId)!).push(id);
  const known = new Map<string, string>();
  const revOf = (id: string): string => {
    let rev = known.get(id);
    if (rev === undefined) {
      const own = ownMark(nodes[id]!);
      const children = inside.get(id);
      known.set(id, (rev = children ? markOf([own, ...children.sort().map((child) => [child, revOf(child)])]) : own));
    }
    return rev;
  };
  return revOf;
}

/** The words in a layer, or in all that is in it, for a refusal. */
function wordsIn(nodes: Nodes, id: string): string {
  const under = (node: SceneNode): boolean => {
    for (let n: SceneNode | undefined = node; n; n = n.parentId === null ? undefined : nodes[n.parentId]) if (n.id === id) return true;
    return false;
  };
  return Object.values(nodes).flatMap((node) => ("content" in node && node.content.trim() && under(node) ? [node.content] : [])).join("\n");
}

/** Whether `props` puts other words or another drawing in place of what somebody made: a text's, a path's. */
const rewrites = (node: SceneNode, props: NodeProps): boolean =>
  ("content" in node && !!node.content && typeof props.content === "string" && props.content !== node.content) || ("points" in node && node.points.length > 0 && !!props.points && markOf(props.points) !== markOf(node.points));

/**
 * The layers an agent's `ops` would replace or delete without having read them as they are, each op with its `rev`. A layer
 * that goes with a frame or group needs none of its own. Setting other props than a text's words or a path's points asks for none; those
 * that are there already, and a layer put where the same one stands, are its own call, sent again.
 */
export function unreadLayers(nodes: Nodes, ops: readonly (Op & { rev?: unknown })[]): Unread[] {
  const revOf = revsOf(nodes);
  const going = new Set(ops.flatMap((op) => (op.type === "delete" ? [op.id] : [])));
  /** The outermost one that goes with `id` in it: that one answers for it. */
  const top = (id: string): string => {
    let at = id;
    for (let up = nodes[id]?.parentId ?? null; up !== null && going.has(up); up = nodes[up]?.parentId ?? null) at = up;
    return at;
  };
  const unread = new Map<string, Unread>();
  for (const op of ops) {
    const id = op.type === "create" ? op.node?.id : op.id;
    const node = Object.hasOwn(nodes, id) ? nodes[id] : undefined;
    if (!node || unread.has(id)) continue;
    if (op.type === "delete" && top(id) !== id) continue;
    if (op.type === "set" && !rewrites(node, op.props)) continue;
    if (op.type === "create" && (op.keep || op.was !== undefined || ownMark(op.node) === ownMark(node))) continue;
    const now = revOf(id);
    if (op.rev !== now) unread.set(id, { what: `Layer ${id} (${node.type} ${JSON.stringify(node.name)})`, named: op.rev, now, get text() { return wordsIn(nodes, id); } });
  }
  return [...unread.values()];
}

/** The most revs the answer to a batch has: read has the rest. */
const MOST = 200;
/** The revs of the layers a batch names, as they are after it, for its answer. */
export function revsAfter(nodes: Nodes, ops: readonly Op[]): Record<string, string> {
  const revOf = revsOf(nodes);
  const ids = new Set(ops.map((op) => (op.type === "create" ? op.node.id : op.id)).filter((id) => Object.hasOwn(nodes, id)));
  return Object.fromEntries([...ids].slice(0, MOST).map((id) => [id, revOf(id)]));
}
