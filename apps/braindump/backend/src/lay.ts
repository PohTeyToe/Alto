// Two people's changes to one dump, in one text: the page lays what is in its box over the file's newer text with this,
// and the host a save that doesn't say what it was over.
import { rebase, stretch } from "alto-ui/rebase";

/**
 * `mine`, changed from `base`, over the file as it is now (`theirs`): both changes (alto-ui/rebase). Where both changed
 * the same words theirs stay, and the lines written in `mine` go below, so nobody's words go. `move` takes an offset
 * in `mine` to the new text, for the caret.
 */
export function lay(base: string, mine: string, theirs: string): { text: string; move: (offset: number) => number } {
  const both = rebase(base, mine, theirs);
  if (!both.lost) return both;
  const { from, toB } = stretch(base, mine);
  if (!mine.slice(from, toB).trim()) return { text: theirs, move: (i) => Math.min(i, theirs.length) };
  // The whole lines, so they can be read.
  const start = mine.lastIndexOf("\n", from - 1) + 1;
  const end = mine.indexOf("\n", toB) < 0 ? mine.length : mine.indexOf("\n", toB);
  const text = below(theirs, mine.slice(start, end));
  return { text, move: (i) => (text === theirs ? Math.min(i, text.length) : text.length - Math.min(end - start, Math.max(0, end - i))) };
}

/** `text` below `own`, or in its place when that is blank; `own` as it is when it has it already. */
export const below = (own: string, text: string) => (!text.trim() || own.includes(text) ? own : own.trim() ? `${own.trimEnd()}\n\n${text}` : text);
