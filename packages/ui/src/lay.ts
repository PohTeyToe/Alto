// Two people's changes to one text, in one text (a dump, a sticky, a note on a board): what each of them wrote stays.
// What becomes of the words both changed is decided here alone (lay). And how a field shows it while somebody types in it.
import { holds, rebase, stretch } from "./rebase";

/**
 * `mine`, changed from `base`, over the file as it is now (`theirs`): both changes (alto-ui/rebase). Where both changed
 * the same words theirs stay, and the lines written in `mine` go below, so nobody's words go. `move` takes an offset
 * in `mine` to the new text, for the caret. `line`: a text of one line (a table's cell): what two wrote in an empty one
 * stands side by side, `mine` first, as the file has it (lay-blocks' bothCells).
 */
export function lay(base: string, mine: string, theirs: string, line = false): { text: string; move: (offset: number) => number } {
  // Two who began in one empty text wrote two, not one.
  const begun = !base.trim() && !!mine.trim() && !!theirs.trim() && mine !== theirs;
  if (begun && line) return { text: `${mine} ${theirs}`, move: (i) => i };
  const both = begun ? { lost: true as const } : rebase(base, mine, theirs);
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
const has = (own: string, text: string) => linesOf(own).includes(linesOf(text));

/** A save on its way: the words sent, and the file's they were changed from. */
export type Save = { from: string; text: string; n: number; before: Save[] };
/**
 * Whether `file` has what was typed in a save nobody answered, so it isn't laid in twice: it stands there once more than
 * before. A letter or two do that by chance, so for those what changed around them has to say so too (alto-ui/rebase's holds).
 */
const reached = ({ from, text }: Pick<Save, "from" | "text">, file: string) => {
  const { from: at, toB } = stretch(from, text);
  const typed = text.slice(at, toB).trim();
  return typed ? file.split(typed).length > from.split(typed).length && (typed.length > 3 || holds(from, text, file)) : holds(from, text, file);
};
/** The last of `saves` that `file` has. */
const lastIn = (saves: readonly Save[], file: string) => saves.filter((save) => reached(save, file)).at(-1);

/**
 * What the words in a field were changed from, while its saves go out and are answered, fail, or are never answered: a
 * save that failed may have reached the file all the same, which only shows in the file's next words. One field, one Base.
 */
export class Base {
  #from: string;
  /** The saves that failed since the file was heard, and that it didn't have then: one may still show in its next words. */
  #unsure: Save[] = [];
  #n = 0;

  constructor(file: string) {
    this.#from = file;
  }

  /** The file's words the field's are changed from now, or those last sent. */
  get from(): string {
    return this.#from;
  }

  /** The file says `file`: answers what the field's words were changed from, to lay the two together. */
  heard(file: string): string {
    const was = lastIn(this.#unsure, file)?.text ?? this.#from;
    this.#unsure = [];
    this.#from = file;
    return was;
  }

  /** The field's words go out. */
  sent(text: string): Save {
    // What failed before is in these words too: once they are in the file, that says nothing of the earlier save.
    const save = { from: this.#from, text, n: ++this.#n, before: this.#unsure };
    this.#unsure = [];
    this.#from = text;
    return save;
  }

  /** The file has the save, and with it whatever failed before it. */
  kept(save: Save): void {
    this.#unsure = this.#unsure.filter((other) => other.n > save.n);
  }

  /** The save failed, and the file says `file` now. Answers whether its words are to be laid into the field again: the file's were heard without them meanwhile. */
  failed(save: Save, file: string): boolean {
    const { from, text, before } = save;
    const there = lastIn([...before, save], file);
    if (this.#from === text) {
      this.#from = there?.text ?? from;
      this.#unsure = there ? [] : [...before, save];
      return false;
    }
    if (there === save) return false;
    this.#unsure = [...this.#unsure, { ...save, from: this.#from, text: lay(from, text, this.#from).text }];
    return true;
  }
}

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
