// One person's typing laid over someone else's change to the same text (Slides' deck, a Markdown document): where
// each changed it (stretch), where the caret or a selection is after it (kept), and both changes in one text where they
// touch different parts (rebase).
import { beginAt, findAgain } from "./find-again";
import { hunksOf } from "./line-hunks";

/** Where `b` differs from `a`, two texts or two lists, as one stretch: from `from` in both, to `to` in `a` and `toB` in `b`. */
export function stretch(a: ArrayLike<string>, b: ArrayLike<string>) {
  const n = Math.min(a.length, b.length);
  let from = 0;
  while (from < n && a[from] === b[from]) from++;
  let end = 0;
  while (end < n - from && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  return { from, to: a.length - end, toB: b.length - end };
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
  if (end <= d.from) return [start, end];
  if (start >= d.to) {
    const shift = d.toB - d.to;
    return [start + shift, end + shift];
  }
  // Both endpoints can survive even when someone replaced every word between them.
  const found = findAgain(was, now, start, end);
  if (found !== undefined) return [found, found + end - start];
  if (start < end) return undefined;
  return [d.toB, d.toB];
}

type Rebased = { lost?: undefined; text: string; move: (offset: number) => number } | { lost: true };

/**
 * The person's typing (`mine`, over `base`) laid over the file as it is now (`theirs`, which someone else changed since
 * `base`): both changes, when they touch different parts of the text, on one side of the typing or both. Where they
 * overlap there is no text with both (`lost`): the caller says whose stays, or asks (alto-ui/lay keeps both).
 * `move` takes an offset in `mine` to the merged text, for the caret: exactly within the typing, else by the stretch
 * that changed.
 */
export function rebase(base: string, mine: string, theirs: string): Rebased {
  const m = stretch(base, mine);
  const merged = (text: string, at = m.from): Rebased => {
    const d = stretch(mine, text);
    return { text, move: (i: number) => (i >= m.from && i <= m.toB ? at + i - m.from : i >= d.to ? i + d.toB - d.to : Math.min(i, d.toB)) };
  };
  if (theirs === base || mine === base) return merged(theirs === base ? mine : theirs);
  // The same change on both sides (this page's own save read back before it answered): once, not twice.
  if (theirs === mine) return merged(mine);
  const t = stretch(base, theirs);
  // What they did letter by letter: with more than one change of theirs, right before and after the typing, say, the stretch says too little.
  // `added`: only where they took nothing out, as letters that happen to be the same in what they took out and put in would cut their words.
  const between = (added: boolean) => {
    const hunks = hunksOf(base.slice(t.from, t.to).split(""), theirs.slice(t.from, t.toB).split("")).map((h) => ({ from: h.from + t.from, to: h.to + t.from, by: h.toB - h.fromB - (h.to - h.from) }));
    if (added && hunks.some((h) => h.to > h.from)) return undefined;
    if (!hunks.every((h) => h.to < m.from || h.from > m.to || (h.from === h.to && (h.from === m.from || h.from === m.to)))) return undefined;
    // What they put right where the typing is goes after it; before what it replaces.
    const by = hunks.reduce((sum, h) => (h.from < m.from || (h.from === m.from && m.to > m.from) ? sum + h.by : sum), 0);
    return merged(theirs.slice(0, m.from + by) + mine.slice(m.from, m.toB) + theirs.slice(m.to + by), m.from + by);
  };
  const near = (m.to === t.from || t.to === m.from) && t.to > t.from && t.toB > t.from ? between(true) : undefined;
  if (near) return near;
  if (m.to <= t.from) return merged(mine.slice(0, m.toB) + base.slice(m.to, t.from) + theirs.slice(t.from));
  if (t.to <= m.from) return merged(theirs.slice(0, t.toB) + base.slice(t.to, m.from) + mine.slice(m.from), t.toB + m.from - t.to);
  // Their changes on both sides of the typing: find what the person changed, with the text around it, once in theirs.
  const at = findAgain(base, theirs, m.from, m.to);
  if (at !== undefined) return merged(theirs.slice(0, at) + mine.slice(m.from, m.toB) + theirs.slice(at + m.to - m.from), at);
  return between(false) ?? { lost: true };
}

/**
 * Whether `now`, a newer text, holds a save of `sent` (typed over `was`) whose answer never came (lost with a restart):
 * it does when what changed from `sent` to `now` keeps clear of the typing, and it doesn't when what changed from `was`
 * does. When neither tells, it does: typing kept once is safer than typing laid in twice.
 */
export function holds(was: string, sent: string, now: string): boolean {
  const m = stretch(was, sent);
  const apart = (d: { from: number; to: number }, from: number, to: number) => d.to <= from || d.from >= to;
  return apart(stretch(sent, now), m.from, m.toB) || !apart(stretch(was, now), m.from, m.to);
}
