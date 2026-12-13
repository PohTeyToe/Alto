// A stretch of a text found again in the text as someone else changed it (Markdown's selection, Slides' typing and
// selection): by its own words and the unchanged text around it.

/**
 * How much unchanged text on each side of a stretch finds it again: the most that is still there. Down to one character
 * (someone else changed the lines right next to it): once in both texts still says it is the same stretch.
 */
const CONTEXT = [40, 20, 10, 5, 2, 1];

/**
 * Where `part` is in `text`, when it is there exactly once; else -1. A stretch found again has to be once in the text
 * it came from too: text that was twice there and is once now only because the other one changed is the other one.
 */
function once(text: string, part: string) {
  const at = text.indexOf(part);
  return at >= 0 && text.indexOf(part, at + 1) < 0 ? at : -1;
}

/** Where one text differs from another, as one stretch: from `from` in both, to `to` in the first and `toB` in the second. */
export type Stretch = { from: number; to: number; toB: number };

/**
 * `d` (a change from `was` to `now`, found by their common start and end) begun at `at`, before where it was found, when
 * the texts allow it, else `d`. A line put in after a shared start ("- Limes\n" before "- Beans") is found after the
 * "- "; begun where a selection does, it goes before the selection instead of into it.
 */
export function beginAt(was: string, now: string, d: Stretch, at: number): Stretch {
  let { from, to, toB } = d;
  while (from > at) {
    const c = was[from - 1];
    // Moved back a character, the change takes `c` in and gives up its own last character: the same in both texts.
    if ((to > from ? was[to - 1] : c) !== (toB > from ? now[toB - 1] : c)) return d;
    from--;
    to--;
    toB--;
  }
  return { from, to, toB };
}

/**
 * Where `start`–`end` of `was` begins in `now`: the stretch with up to CONTEXT characters on each side, once in both
 * texts. Undefined when it isn't (it changed, or the text around it did).
 */
export function findAgain(was: string, now: string, start: number, end: number): number | undefined {
  for (const k of CONTEXT) {
    const before = was.slice(Math.max(0, start - k), start);
    const around = before + was.slice(start, end) + was.slice(end, end + k);
    const at = once(now, around);
    if (at >= 0 && once(was, around) >= 0) return at + before.length;
  }
  return undefined;
}
