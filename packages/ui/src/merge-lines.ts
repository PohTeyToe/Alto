// Two changes to one text put together line by line (IDE's files, on its page and in its backend): the well-known
// three-way merge, on the `diff` package's line diff.
import { diffArrays } from "diff";

/** `base`'s lines from `from` to `to`, and what they became. An empty range is lines added there. */
type Change = { from: number; to: number; lines: string[] };

/** The most lines added and removed the diff looks for; past it, what lies between the lines both start and end with is one change. */
const MAX_EDIT = 1000;

function changes(base: string[], next: string[]): Change[] {
  const parts = diffArrays(base, next, { maxEditLength: MAX_EDIT });
  if (!parts) {
    const n = Math.min(base.length, next.length);
    let head = 0;
    while (head < n && base[head] === next[head]) head++;
    let tail = 0;
    while (tail < n - head && base[base.length - 1 - tail] === next[next.length - 1 - tail]) tail++;
    return [{ from: head, to: base.length - tail, lines: next.slice(head, next.length - tail) }];
  }
  const out: Change[] = [];
  let at = 0;
  let open: Change | undefined;
  for (const { added, removed, value } of parts) {
    if (!added && !removed) {
      at += value.length;
      open = undefined;
      continue;
    }
    if (!open) out.push((open = { from: at, to: at, lines: [] }));
    if (added) open.lines.push(...value);
    else open.to = at += value.length;
  }
  return out;
}

/** Whether both change the same lines, or add lines at the same place. Lines next to each other are not the same. */
const meet = (a: Change, b: Change) => (a.from < b.to && b.from < a.to) || (a.from === a.to && b.from === b.to && a.from === b.from);
const alike = (a: Change, b: Change) => a.from === b.from && a.to === b.to && a.lines.length === b.lines.length && a.lines.every((line, i) => line === b.lines[i]);

/**
 * `mine` and `theirs`, each changed from `base`, in one text. Where both changed the same lines, `mine` is what stands and
 * `clash` says so: their change to those lines isn't in it. The same change on both sides is made once.
 */
export function mergeLines(base: string, mine: string, theirs: string): { text: string; clash: boolean } {
  if (theirs === base || theirs === mine) return { text: mine, clash: false };
  if (mine === base) return { text: theirs, clash: false };
  const lines = base.split("\n");
  const ours = changes(lines, mine.split("\n"));
  let clash = false;
  const rest = changes(lines, theirs.split("\n")).filter((change) => {
    const met = ours.filter((own) => meet(own, change));
    clash ||= met.some((own) => !alike(own, change));
    return !met.length;
  });
  const out: string[] = [];
  let at = 0;
  // Lines added where the other side's change begins come before it.
  for (const change of [...ours, ...rest].sort((a, b) => a.from - b.from || a.to - b.to)) {
    for (; at < change.from; at++) out.push(lines[at]!);
    for (const line of change.lines) out.push(line);
    at = change.to;
  }
  for (; at < lines.length; at++) out.push(lines[at]!);
  return { text: out.join("\n"), clash };
}
