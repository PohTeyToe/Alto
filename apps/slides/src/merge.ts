// How the page lays one person's typing and others' changes together (main.tsx): the caret and selection through someone
// else's change (kept), typing over a deck that moved (rebase, holds), and, where the typing won over someone's lines,
// just those lines (lineRanges, conflicts) and putting them back (restore).
import { beginAt, findAgain } from "alto-ui/find-again";
import { lineHunks } from "alto-ui/line-hunks";
import { mergeLines } from "alto-ui/merge-lines";
import { holds as holdsText, rebase as rebaseText, stretch } from "alto-ui/rebase";

/**
 * Merge separate runs of lines so a change between two edits stays and a shared change goes in once. On the same
 * line two people may still have changed different words. Where even those clash, the typing wins on that line.
 */
export function rebase(was: string, mine: string, now: string) {
  const { text, clash } = mergeLines(was, mine, now);
  if (clash) {
    const typed = rebaseText(was, mine, now);
    if (!typed.lost) return typed;
  }
  // The selection through a change of whole lines goes by `kept`.
  return { text, lost: clash, move: undefined };
}

/**
 * Where a selection in `was` is in `now`, which someone else changed: outside what changed, with the text around it;
 * inside, found again by the text it had and around it (findAgain). Not found once, a caret closes up where the change
 * ends, and a selection is undefined: put anywhere, typing over it would replace the wrong text or none.
 */
export function kept(was: string, now: string, start: number, end: number): [number, number] | undefined {
  const changed = stretch(was, now);
  // Text put in right at a selection's start (or after a start it shares: "- Limes" before a selected "- Beans") goes
  // before it, not into it; a caret stays before such text.
  const d = start < end && start < changed.from ? beginAt(was, now, changed, start) : changed;
  const before = start < end && d.to === d.from && start === d.from;
  const outside = (i: number) => (i <= d.from && !(before && i === start) ? i : i >= d.to ? i + d.toB - d.to : undefined);
  const [from, to] = [outside(start), outside(end)];
  // A change within the selection (one save putting lines on both sides of it) would stretch it over that change:
  // the selected text found again, untouched, is where it went.
  const found = from === undefined || to === undefined || (d.from < end && d.to > start) ? findAgain(was, now, start, end) : undefined;
  if (found !== undefined) return [found, found + end - start];
  if (from !== undefined && to !== undefined) return [from, to];
  if (start < end) return undefined;
  const at = Math.min(start, d.toB);
  return [at, at];
}

/** A stretch of the deck the page's base has (start to end), kept up to date as the base moves (shiftRanges). */
export type Range = { from: number; to: number };
/** Whether a hunk's stretch from `from` to `to` meets a range: overlaps it, or, either empty, touches it. */
const meets = (from: number, to: number, r: Range) => (from < r.to && r.from < to) || ((from === to || r.from === r.to) && from <= r.to && r.from <= to);

/** If the file changed only outside the lines of an unanswered save, its edits still need to go in. */
export function holds(was: string, sent: string, now: string): boolean {
  if (sent === now) return true;
  if (!holdsText(was, sent, now)) return false;
  const typing = lineHunks(was, sent);
  return lineHunks(was, now).some((h) => typing.some((t) => meets(h.from, h.to, t)));
}

/** Just the lines that changed from `was` to `now` and the merge replaced, before the person types any more. */
export function lineRanges(was: string, now: string, merged: string): Range[] {
  const replaced = lineHunks(now, merged);
  return lineHunks(was, now)
    .map((h) => ({ from: h.fromB, to: h.toB }))
    .filter((r) => replaced.some((h) => meets(h.from, h.to, r)));
}

/**
 * `ranges`, in `was`, moved to where their text is in `now`: past a change before them, and stretched over one that
 * changed their lines. In place, so a save holding them sees them move.
 */
export function shiftRanges(ranges: Range[], was: string, now: string) {
  if (!ranges.length || was === now) return;
  const hunks = lineHunks(was, now);
  const at = (i: number, start: boolean) => {
    let shift = 0;
    for (const h of hunks) {
      if (h.to <= i && !(start && h.from === h.to && h.from === i)) shift += h.toB - h.fromB - (h.to - h.from);
      else if (h.from < i) return start ? h.fromB : h.toB;
      else break;
    }
    return i + shift;
  };
  for (const r of ranges) [r.from, r.to] = [at(r.from, true), at(r.to, false)];
}

/**
 * What a save of `value` over `base` replaced of others' lines (`ranges`, in `base`): each stretch of `base` whose lines
 * the typing changed where it meets a range, with the typing's text there (`text`). None: the typing left their lines be.
 */
export function conflicts(base: string, value: string, ranges: Range[]): { from: number; to: number; text: string }[] {
  if (!ranges.length) return [];
  return lineHunks(base, value)
    .filter((h) => ranges.some((r) => meets(h.from, h.to, r)))
    .map((h) => ({ from: h.from, to: h.to, text: value.slice(h.fromB, h.toB) }));
}

/**
 * `replaced`'s lines that `won` took over (each stretch where they differ) put back into `deck`, where `deck` still has
 * them as `won` had them: the deck with them back, and where in `deck` each went (`ranges`, what the putting back
 * replaces in turn). Undefined when someone changed any of those lines since: then they can't go back on their own.
 */
export function restore(won: string, replaced: string, deck: string): { text: string; ranges: Range[] } | undefined {
  const back = lineHunks(won, replaced);
  const since = lineHunks(won, deck);
  if (!back.length) return undefined;
  const placed: { from: number; to: number; text: string }[] = [];
  for (const h of back) {
    if (since.some((s) => meets(s.from, s.to, h))) return undefined;
    const shift = since.filter((s) => s.to <= h.from).reduce((sum, s) => sum + s.toB - s.fromB - (s.to - s.from), 0);
    placed.push({ from: h.from + shift, to: h.to + shift, text: replaced.slice(h.fromB, h.toB) });
  }
  let text = deck;
  for (const p of [...placed].reverse()) text = text.slice(0, p.from) + p.text + text.slice(p.to);
  return { text, ranges: placed.map((p) => ({ from: p.from, to: p.to })) };
}
