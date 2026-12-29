import type { TimelineBlock, TimelinePoint } from "./build-timeline";

/** One row of the lane view: a subject the talk turned to, or a point made on one. */
export type LaneRow = (
  | { kind: "subject"; key: string; block: TimelineBlock; point?: undefined }
  | { kind: "point"; key: string; block: TimelineBlock; point: TimelinePoint }
) & {
  /** The column of the row's lane. */
  column: number;
  /** The color of the row's lane: a top-level subject's own, which the subjects under it share. */
  hue: number;
  /** The row's subject is resolved, so its lane is drawn as finished. */
  done: boolean;
  /** This row opens its lane. */
  opens: boolean;
  /** The column of the lane this one branches off, on the row that opens a subject under another. */
  forkFrom?: number;
  /** Every lane passing through the row: whether its line comes in from above and goes on below. */
  lines: { lane: string; column: number; hue: number; done: boolean; up: boolean; down: boolean }[];
};

/**
 * The timeline as lanes, like a commit graph read top to bottom: every subject is a lane of its own, and its points stay
 * on it, but rows go in the order they were said, so coming back to an earlier subject adds to its lane further down.
 * Top-level subjects are lines of their own, never joined; a subject under another branches off its parent's lane,
 * whose line reaches down to where the branch starts. Each lane holds its column from its first row to its last, and
 * columns are reused once a lane is over.
 */
export function buildLanes(blocks: readonly TimelineBlock[]): { rows: LaneRow[]; columns: number } {
  type Draft = Pick<LaneRow, "kind" | "key" | "block" | "point"> & { index: number };
  const drafts = blocks
    .flatMap((block): Draft[] => [
      { kind: "subject", key: block.key, block, index: block.index },
      ...block.points.map((point) => ({ kind: "point" as const, key: point.key, block, point, index: point.index })),
    ])
    .sort((a, b) => a.index - b.index);

  const first = new Map<string, number>();
  const last = new Map<string, number>();
  const parentOf = new Map<string, string>();
  const done = new Set<string>();
  drafts.forEach(({ block }, r) => {
    const lane = block.subject.id;
    if (block.subject.status === "resolved") done.add(lane);
    if (!first.has(lane)) first.set(lane, r);
    last.set(lane, r);
    if (block.parent) parentOf.set(lane, block.parent.id);
  });
  // A parent's line runs on to its last branch, which starts off it.
  const lastBranch = new Map<string, number>();
  for (const [lane, parent] of parentOf)
    if (first.has(parent)) lastBranch.set(parent, Math.max(lastBranch.get(parent) ?? -1, first.get(lane)!));
  const until = (lane: string) => Math.max(last.get(lane)!, lastBranch.get(lane) ?? -1);

  const columnOf = new Map<string, number>();
  const hueOf = new Map<string, number>();
  let hues = 0;
  const taken: (string | undefined)[] = [];
  const rows = drafts.map(({ index: _, ...draft }, r): LaneRow => {
    const lane = draft.block.subject.id;
    // A lane is over after its last row, or the row its last branch starts on, and its column is free from then on.
    taken.forEach((other, column) => {
      if (other && until(other) < r) taken[column] = undefined;
    });
    const opens = first.get(lane) === r;
    if (opens) {
      let column = taken.findIndex((other) => !other);
      if (column === -1) column = taken.length;
      taken[column] = lane;
      columnOf.set(lane, column);
      const parent = parentOf.get(lane);
      hueOf.set(lane, parent && hueOf.has(parent) ? hueOf.get(parent)! : hues++);
    }
    const parent = parentOf.get(lane);
    const forkFrom = opens && parent && columnOf.has(parent) && until(parent) >= r ? columnOf.get(parent) : undefined;
    const lines = taken.flatMap((other, column) => {
      if (!other) return [];
      // Past its own rows, a lane's line only carries on down to a branch below.
      const branchBelow = (lastBranch.get(other) ?? -1) > r;
      const own = r <= last.get(other)!;
      const up = first.get(other)! < r && (own || branchBelow);
      const down = last.get(other)! > r || branchBelow;
      return up || down ? [{ lane: other, column, hue: hueOf.get(other)!, done: done.has(other), up, down }] : [];
    });
    return {
      ...(draft as LaneRow),
      column: columnOf.get(lane)!,
      hue: hueOf.get(lane)!,
      done: done.has(lane),
      opens,
      ...(forkFrom !== undefined ? { forkFrom } : {}),
      lines,
    };
  });
  return { rows, columns: Math.max(1, ...rows.map((row) => row.column + 1)) };
}
