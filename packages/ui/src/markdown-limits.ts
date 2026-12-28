// How much Markdown a page draws of one text. Past it the text is shown as it was written.

const SOURCE_MAX = 512 * 1024;
const CELLS_MAX = 100_000;
const ELEMENTS_MAX = 100_000;
const DEPTH_MAX = 250;

/** How many cells its tables come to at most: each line that could be the one under a header, times the lines up to a blank one. */
function cellsIn(source: string): number {
  let cells = 0;
  let columns = 0;
  // A lone \r ends a line too, and only spaces make a blank one.
  for (const line of source.split(/\r\n?|\n/)) {
    if (/^[ \t]*$/.test(line)) columns = 0;
    else if (line.includes("|") && line.includes("-") && /^[\s>*+\d.)|:-]+$/.test(line)) columns = Math.max(columns, line.split("|").length);
    cells += columns;
  }
  return cells;
}

/** A hundred quotes or lists that begin in each other, wherever in a line (a footnote's begin after its name). */
const DEEP = /(?:(?:>|[-+*][ \t]|\d{1,9}[.)][ \t])[ \t]*){100}/;
/** Hundreds of stars, or a hundred brackets, in a row: each looks for its other half in all the others. */
const RUN = /([*_~])\1{299}|(?:!?\[){100}/;

/** How long its links' addresses can come to: one written once ([a]: …) may be used any number of times, and is copied for each. */
const ADDRESSES_MAX = 64 * 1024 * 1024;
function addressesIn(source: string): number {
  let longest = 0;
  for (const [line] of source.matchAll(/^[ \t>]*\[[^\]\r\n]+\]:.*/gm)) longest = Math.max(longest, line.length);
  return longest > 2000 ? longest * source.split("[").length : 0;
}

/**
 * Whether `source` is more than a page draws. Its rows are filled up to the header's columns, so a table can ask for far
 * more cells than it has characters: one that somebody wrote never does.
 */
export const tooMuch = (source: string): boolean =>
  source.length > SOURCE_MAX || cellsIn(source) > Math.min(CELLS_MAX, Math.max(2000, source.length)) || DEEP.test(source) || RUN.test(source) || addressesIn(source) > ADDRESSES_MAX;

/** What a rehype step reads of an element. */
type Node = { type: string; children?: unknown[] };

/** A rehype step that throws where the page would get too many elements, or too deep in each other. */
export const bounded = () => (tree: Node) => {
  let left = ELEMENTS_MAX;
  let level: Node[] = [tree];
  for (let depth = 0; level.length; depth++) {
    if ((left -= level.length) < 0 || depth > DEPTH_MAX) throw new Error("Too much Markdown to draw.");
    level = level.flatMap((n) => (n.children ?? []) as Node[]).filter((n) => n.type === "element");
  }
};
