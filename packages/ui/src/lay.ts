// Two people's changes to one text, in one text (a dump, a sticky, a note on a board): what each of them wrote stays.
// What becomes of the words both changed is decided here alone (lay). And how a field shows it while somebody types in it.
import { holds, rebase, stretch } from "./rebase";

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

/** Words sent with those they were changed from, whose answer didn't say that the file has them. */
export type Unsure = { from: string; text: string };
/** Whether what was typed in `sent` stands in `file`: `holds` also says yes where it can't tell, and then words that never reached the file would go. */
const kept = ({ from, text }: Unsure, file: string) => {
  const { from: at, toB } = stretch(from, text);
  const typed = text.slice(at, toB).trim();
  return !typed || file.split(typed).length > from.split(typed).length;
};
/** What a field's words are changed from, as the file now says `file`: `sent`, where the file has it after all (its answer was lost), so it isn't laid in twice; else `from`. */
export const baseOf = (from: string, sent: Unsure | undefined, file: string): string => (sent && holds(sent.from, sent.text, file) && kept(sent, file) ? sent.text : from);

/** `text` below `own`, or in its place when that is blank; `own` as it is when it has it already. */
export const below = (own: string, text: string) => (!text.trim() || has(own, text) ? own : own.trim() ? `${own.trimEnd()}\n\n${text}` : text);

/** Where a caret at `at` in a text is once somebody else made it `now`: words they put in right there come after it. */
export function carried(was: string, now: string, at: number): number {
  const typed = rebase(was, `${was.slice(0, at)}\0${was.slice(at)}`, now);
  return Math.min(typed.lost ? stretch(was, now).toB : typed.move(at), now.length);
}

/**
 * Lays the file's newer text (`theirs`) over what a field shows (`mine`, changed from `from`), and puts the
 * result and the selection into the element itself. Answers what the field shows then. Whoever calls it sets what they
 * compare the next key with in the same step: a text the field gets only when React draws lets a key in between be
 * read as if its writer had taken out what they never saw. React's own next draw finds the text there already.
 */
export function layInto(field: HTMLInputElement | HTMLTextAreaElement, from: string, mine: string, theirs: string): string {
  const both = lay(from, mine, theirs);
  if (both.text === mine) return mine;
  const { selectionStart, selectionEnd } = field;
  const [start, end] = [both.move(selectionStart ?? 0), both.move(selectionEnd ?? 0)];
  // Words picked that somebody changed are picked no more: typing would take out what isn't seen yet.
  const picked = both.text.slice(start, end) === mine.slice(selectionStart ?? 0, selectionEnd ?? 0);
  field.value = both.text;
  if (document.activeElement === field) field.setSelectionRange(picked ? start : end, end);
  return both.text;
}
