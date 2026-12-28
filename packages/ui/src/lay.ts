// Two people's changes to one text, in one text (a dump, a sticky, a note on a board): what each of them wrote stays.
// What becomes of the words both changed is decided here alone (lay).
import { rebase, stretch } from "./rebase";

/**
 * `mine`, changed from `base`, over the file as it is now (`theirs`): both changes (alto-ui/rebase). Where both changed
 * the same words theirs stay, and the lines written in `mine` go below, so nobody's words go. `move` takes an offset
 * in `mine` to the new text, for the caret.
 */
export function lay(base: string, mine: string, theirs: string): { text: string; move: (offset: number) => number } {
  const both = rebase(base, mine, theirs);
  const { from, to, toB } = stretch(base, mine);
  // In what is being typed the caret stays there; anywhere else it stays with the words around it.
  if (!both.lost) return { text: both.text, move: (i) => ((to > from || toB > from) && i >= from && i <= toB ? both.move(i) : carried(mine, both.text, i)) };
  if (!mine.slice(from, toB).trim()) return { text: theirs, move: (i) => Math.min(i, theirs.length) };
  // The whole lines, so they can be read.
  const start = mine.lastIndexOf("\n", from - 1) + 1;
  const end = mine.indexOf("\n", toB) < 0 ? mine.length : mine.indexOf("\n", toB);
  const text = below(theirs, mine.slice(start, end));
  return { text, move: (i) => (text === theirs ? Math.min(i, text.length) : text.length - Math.min(end - start, Math.max(0, end - i))) };
}

/** Its lines, without the spaces that end them and the blank ones around it. */
const linesOf = (text: string) => `\n${text.split("\n").map((line) => line.trimEnd()).join("\n").replace(/^\n+|\n+$/g, "")}\n`;

/** Whether `own` has `text` already, as lines of its own: "no" isn't in "I know". */
export const has = (own: string, text: string) => linesOf(own).includes(linesOf(text));

/** `text` below `own`, or in its place when that is blank; `own` as it is when it has it already. */
export const below = (own: string, text: string) => (!text.trim() || has(own, text) ? own : own.trim() ? `${own.trimEnd()}\n\n${text}` : text);

/** Where a caret at `at` in a text is once somebody else made it `now`: words they put in right there come after it. */
export function carried(was: string, now: string, at: number): number {
  const typed = rebase(was, `${was.slice(0, at)}\0${was.slice(at)}`, now);
  return Math.min(typed.lost ? stretch(was, now).toB : typed.move(at), now.length);
}
