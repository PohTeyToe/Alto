// How much Markdown a page draws of one text. Past it the text is shown as it was written.

/** As much as any app takes (Preview's files 1 MB, Markdown's documents 900 KB): most of a long one may be a picture in it. */
const SOURCE_MAX = 1024 * 1024;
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
/** The same where it counts: `*so*` in a line's middle is none. */
const BEGINS = new RegExp(`^[ \\t]*(?:\\[\\^[^\\]]*\\]:[ \\t]*)?(${NESTED.source})`);
const NEST_MAX = 100;
const DEEP = new RegExp(NESTED.source.replace(/\+$/, `{${NEST_MAX}}`));

/** A line that surely begins a block of its own, whatever came before it: a blank one, a bullet, a heading. */
const APART = /^(?: {0,3}>)* {0,3}(?:[-+*][ \t]+\S|#{1,6}[ \t]|$)/;

/** A line under words that makes them a heading, a rule, or an empty bullet: each looks back over the text before it. */
const UNDERLINE = /^[ \t>]*[-=*_+](?:[ \t]*[-=*_+])*[ \t]*$/;
/** A fence, with whatever may come before it. */
const FENCE = /^[ \t>*+\d.)-]*(?:\[\^[^\]]*\]:[ \t]*)?(?:`{3}|~{3})/;
/** HTML that may go on past a blank line: "```" in it opens no code. */
const LONG_HTML = /<(?:[!?]|pre|script|style|textarea)/i;

/** What a parser stops at within a paragraph. */
const STOP = /\\[^\n]|`+|\*+|_+|~+|!?\[|\]|<(?=[a-z/!?])|[&\n]/gi;
const ENDS: Record<string, string> = { "<!--": "-->", "<?": "?>", "<![CDATA[": "]]>", "<": ">" };
const space = (c: string | undefined) => !c || /\s/.test(c);
const sign = (c: string | undefined) => !!c && /[\p{P}\p{S}]/u.test(c);

/**
 * How much work a paragraph is: how many steps a parser takes back, or ahead, for nothing. What finds its other half costs
 * the way there, so words somebody wrote are nearly free. The numbers make the kinds alike, and a step about 12 ns.
 */
function inlineWork(text: string): number {
  let work = 0;
  // An address goes on to the next space: each that begins in the same word reads the rest of it, and signs at its end are tried one by one.
  let addresses = 0;
  for (const word of text.split(/\s+/)) {
    const starts = word.match(/www\.|https?:|@/gi)?.length;
    if (!starts) continue;
    addresses += starts;
    if (word.length < 50) continue;
    work += 2.4 * starts * word.length;
    for (const [run] of word.matchAll(/(?:[!"')*,.:;<?_~\]]|&[a-z]*;?)+/gi)) work += 0.4 * run.length * run.length;
  }
  /** Where the backticks are, by how many: code ends at as many as it began with. */
  const ticks = new Map<number, number[]>();
  for (const m of text.matchAll(/`+/g)) {
    const same = ticks.get(m[0].length);
    if (same) same.push(m.index);
    else ticks.set(m[0].length, [m.index]);
  }
  /** Marks that may find a partner, by sign and by how many: which stop each was. */
  const open: Record<string, Map<number, number[]>> = { "*": new Map(), _: new Map(), "~": new Map() };
  let brackets = 0;
  let stops = 0;
  const ends = new Map<string, number>();
  STOP.lastIndex = 0;
  for (let m = STOP.exec(text); m; m = STOP.exec(text)) {
    stops++;
    const [what] = m;
    const at = m.index;
    const c = what[0]!;
    if (c === "`") {
      // None as long, where a backslash took the first of them.
      const end = nextAfter(ticks.get(what.length) ?? [], at);
      if (end === undefined) work += 1.4 * (text.length - at);
      else STOP.lastIndex = end + what.length;
    } else if (c === "<") {
      // A comment and its like end at signs of their own.
      const end = /^(?:<!--|<\?|<!\[CDATA\[)/.exec(text.slice(at, at + 9))?.[0] ?? "<";
      let close = ends.get(end) ?? 0;
      if (close <= at) ends.set(end, (close = text.indexOf(ENDS[end]!, at + 1) + 1 || text.length + 1));
      work += 0.8 * (close - at);
    } else if (c !== "\\" && what.endsWith("[")) brackets++;
    else if (c === "]") {
      work += brackets ? 0.8 : 8 * stops;
      if (brackets) brackets--;
    } else if (c in open) {
      // A long run is taken apart two by two.
      work += 2 * what.length * what.length;
      const [before, after] = [text[at - 1], text[at + what.length]];
      const left = !space(after) && (!sign(after) || space(before) || sign(before));
      const right = !space(before) && (!sign(before) || space(after) || sign(after));
      const mine = open[c]!;
      if (right && (c !== "_" || !left || sign(after))) {
        const partner = mine.get(what.length)?.at(-1);
        work += 4 * (stops - (partner ?? 0));
        if (partner !== undefined) {
          // With it go those between the two.
          for (const same of mine.values()) while (same.length && same[same.length - 1]! >= partner) same.pop();
          continue;
        }
      }
      if (left && (c !== "_" || !right || sign(before))) {
        const same = mine.get(what.length);
        if (same) same.push(stops);
        else mine.set(what.length, [stops]);
      }
    }
  }
  // What opened and found no end is tried at each of the others.
  let alone = 0;
  for (const kind of Object.values(open)) for (const same of kind.values()) alone += same.length;
  // All of them are moved about together, too.
  return work + 8 * alone * alone + 0.1 * stops * stops + 0.3 * (brackets * brackets + addresses * addresses);
}

/** The first of `places` (in order) after `at`. */
function nextAfter(places: number[], at: number): number | undefined {
  let low = 0;
  let high = places.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (places[mid]! <= at) low = mid + 1;
    else high = mid;
  }
  return places[low];
}

/** How much work a text is: its paragraphs', and all over it, each quote and list held against the others, and each line that underlines. */
function workIn(source: string): number {
  let work = 0;
  let nested = 0;
  let underlines = 0;
  let paragraph: string[] = [];
  const end = () => {
    if (paragraph.length) work += inlineWork(paragraph.join("\n"));
    paragraph = [];
  };
  let fences = !LONG_HTML.test(source);
  let fence: string | undefined;
  /** HTML goes on to a blank line. */
  let html = false;
  for (const line of source.split(/\r\n?|\n/)) {
    if (fence) {
      const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line)?.[1];
      if (close && close[0] === fence[0] && close.length >= fence.length) fence = undefined;
      continue;
    }
    if (APART.test(line)) end();
    if (/^[ \t]*$/.test(line)) {
      html = false;
      continue;
    }
    html ||= /^[ \t>*+\d.)-]*</.test(line);
    // At a line's very start it ends whatever was before it, but HTML. Once one is passed over, the next may be its end: none is trusted from there on.
    const passed = FENCE.test(line) && (!fences || html || !/^[`~]/.test(line));
    if (passed) fences = false;
    if (fences && !html) fence = /^(?:(`{3,})[^`]*|(~{3,}).*)$/.exec(line)?.slice(1).find(Boolean);
    if (fence) {
      end();
      continue;
    }
    if (UNDERLINE.test(line)) underlines++;
    nested += BEGINS.exec(line)?.[1]!.match(/>|[-+*][ \t]|\d[.)]/g)?.length ?? 0;
    // What it begins with is no end of code within the paragraph.
    paragraph.push(passed ? line.replace(/`{3,}|~{3,}/, " ") : line);
  }
  end();
  return work + (nested * nested) / 2 + 3 * underlines * underlines;
}
/** About half a second of it; a short text gets less, as a page may show many. */
const workFor = (length: number) => Math.min(4e7, Math.max(4e6, (length * length) / 32));

/**
 * Whether `source` is more than a page draws. Its rows are filled up to the header's columns, so a table can ask for far
 * more cells than it has characters: one that somebody wrote never does.
 */
export function tooMuch(source: string): boolean {
  if (source.length > SOURCE_MAX || cellsIn(source) > Math.min(CELLS_MAX, Math.max(2000, source.length)) || DEEP.test(source)) return true;
  try {
    return workIn(source) > workFor(source.length);
  } catch {
    // The count is only a guard: a fault in it keeps no text from being drawn.
    return false;
  }
}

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

// For an app whose parser makes HTML, not elements (marked: Forge, Markdown, PR Summary).

const HTML_MAX = 4 * 1024 * 1024;
const LISTS_MAX = 100;

/** How deep its quotes and lists are in each other. A browser stops at 512, and shows nothing of what is further in. */
function depthOf(html: string): number {
  let depth = 0;
  let most = 0;
  for (const [, end] of html.matchAll(/<(\/?)(?:blockquote|[uo]l)\b/g)) {
    depth = Math.max(0, depth + (end ? -1 : 1));
    most = Math.max(most, depth);
  }
  return most;
}
/** Whether `html`, made of a text that wasn't too much, is itself more than a page draws. */
export const htmlTooMuch = (html: string): boolean => html.length > HTML_MAX || depthOf(html) > LISTS_MAX;

/**
 * HTML somebody wrote, its tags that style words without their attributes: one never closed begins again in every block
 * after it, once for each of its kind with other attributes, and without them a browser keeps three of a kind. It cuts at
 * the first `>`, one inside a value too, so a value can become HTML here: a sanitizer has to come after it.
 */
export const plainTags = (html: string): string => html.replace(/<(b|big|code|em|font|i|nobr|s|small|strike|strong|tt|u)\b[^>]*(?:>|$)/gi, "<$1>");
