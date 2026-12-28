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

/** What stands for quotes and lists at the start of a line, or of a footnote's text. */
const NESTED = /(?:(?:>|[-+*][ \t]|\d{1,9}[.)][ \t])[ \t]*)+/;
const NEST_MAX = 100;
const DEEP = new RegExp(NESTED.source.replace(/\+$/, `{${NEST_MAX}}`));

/** A line that surely begins a block of its own, whatever came before it: a blank one, a bullet, a heading. */
const APART = /^(?: {0,3}>)* {0,3}(?:[-+*][ \t]+\S|#{1,6}[ \t]|$)/;

/** A line under words that makes them a heading, a rule, or an empty bullet: each looks back over the text before it. */
const UNDERLINE = /^[ \t>]*[-=*_+](?:[ \t]*[-=*_+])*[ \t]*$/;
/** An address by itself, for links to name: `[a]: https://…`. No emphasis or link is looked for in it. */
const DEFINITION = /^\[[^[\]\\]+\]:[ \t]+[^\s<>()[\]\\]+[ \t]*$/;
/** A table's header and the line under it, where every cell stands between two bars. */
const HEADER = /^\|(?:[^|\\`]+\|)+$/;
const DELIMITER = /^\|(?:[ \t]*:?-+:?[ \t]*\|)+$/;
/** HTML that may go on past a blank line: "```" in it opens no code. */
const LONG_HTML = /<(?:[!?]|pre|script|style|textarea)/i;
const bars = (line: string) => line.split("|").length;

/**
 * How much work it is, about. Within a paragraph each mark that emphasizes or links is held against the others, and each
 * address without brackets against all before it, which costs some sixteen times that. All over the text, each quote and
 * list is held against the others, and so is each line that underlines.
 * What surely isn't one paragraph counts apart: the items of a numbered list, a table's rows, a list of definitions; and
 * code between fences costs nothing. These only at the very start of a line and from a blank line on, where nothing before
 * can still go on.
 */
function workIn(source: string): number {
  let work = 0;
  let marks = 0;
  let addresses = 0;
  let html = 0;
  let nested = 0;
  let underlines = 0;
  const end = () => {
    work += marks * marks + 16 * addresses * addresses + 3 * html * html;
    marks = addresses = html = 0;
  };
  const lines = source.split(/\r\n?|\n/);
  const fences = !LONG_HTML.test(source);
  let fence: string | undefined;
  /** What the line before surely was. */
  let was: "blank" | "table" | "definition" | "." | ")" | undefined = "blank";
  for (const [i, line] of lines.entries()) {
    if (fence) {
      const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line)?.[1];
      if (close && close[0] === fence[0] && close.length >= fence.length) fence = was = undefined;
      continue;
    }
    if (APART.test(line)) end();
    if (/^[ \t]*$/.test(line)) {
      was = "blank";
      continue;
    }
    if (fences && was === "blank") fence = /^(?:(`{3,})[^`]*|(~{3,}).*)$/.exec(line)?.slice(1).find(Boolean);
    if (fence) continue;
    const item = /^(\d{1,9})([.)])[ \t]+\S/.exec(line);
    const next = lines[i + 1] ?? "";
    if (item && (was === "blank" || was === item[2] || item[1] === "1")) was = item[2] as "." | ")";
    else if ((was === "blank" && HEADER.test(line) && DELIMITER.test(next) && bars(line) === bars(next)) || (was === "table" && line.startsWith("|"))) was = "table";
    else if ((was === "blank" || was === "definition") && DEFINITION.test(line)) was = "definition";
    else was = undefined;
    if (was) end();
    if (UNDERLINE.test(line)) underlines++;
    if (was === "definition") continue;
    marks += line.match(/[*_~[\]]/g)?.length ?? 0;
    addresses += line.match(/www\.|https?:|@/gi)?.length ?? 0;
    html += line.match(/<[!?]/g)?.length ?? 0;
    nested += NESTED.exec(line)?.[0].match(/>|[-+*][ \t]|\d[.)]/g)?.length ?? 0;
  }
  end();
  return work + (nested * nested) / 2 + 3 * underlines * underlines;
}
/** About half a second of it; a short text gets less, as a page may show many. */
const workFor = (length: number) => Math.min(4e7, Math.max(1e6, (length * length) / 32));

/**
 * Whether `source` is more than a page draws. Its rows are filled up to the header's columns, so a table can ask for far
 * more cells than it has characters: one that somebody wrote never does.
 */
export const tooMuch = (source: string): boolean =>
  source.length > SOURCE_MAX || cellsIn(source) > Math.min(CELLS_MAX, Math.max(2000, source.length)) || DEEP.test(source) || workIn(source) > workFor(source.length);

/** What a step reads of a node of either tree. */
type Node = { type: string; children?: unknown[]; identifier?: string; url?: string; title?: string | null };
const TOO_MUCH = "Too much Markdown to draw.";

/** How long the addresses may be together: one written once ([a]: …) may be used any number of times, and is copied for each. */
const ADDRESSES_MAX = 8 * 1024 * 1024;
/** A remark step that throws past it, wherever and however the addresses are written. */
export const addressed = () => (tree: Node) => {
  const long = new Map<string, number>();
  const used: string[] = [];
  const left = [tree];
  for (let n = left.pop(); n; n = left.pop()) {
    if (n.type === "definition") long.set(n.identifier!, Math.max(long.get(n.identifier!) ?? 0, (n.url?.length ?? 0) + (n.title?.length ?? 0)));
    else if (n.type === "linkReference" || n.type === "imageReference") used.push(n.identifier!);
    for (const c of n.children ?? []) left.push(c as Node);
  }
  let sum = 0;
  for (const id of used) if ((sum += long.get(id) ?? 0) > ADDRESSES_MAX) throw new Error(TOO_MUCH);
};

/** A rehype step that throws where the page would get too many elements, or too deep in each other. */
export const bounded = () => (tree: Node) => {
  let left = ELEMENTS_MAX;
  let level: Node[] = [tree];
  for (let depth = 0; level.length; depth++) {
    if ((left -= level.length) < 0 || depth > DEPTH_MAX) throw new Error(TOO_MUCH);
    level = level.flatMap((n) => (n.children ?? []) as Node[]).filter((n) => n.type === "element");
  }
};
