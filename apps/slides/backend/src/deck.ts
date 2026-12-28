// A deck is Markdown: a line of `---` with a blank line before it starts the next slide, as in Marp and reveal.js. The
// blank line is what tells a slide break from a setext heading ("Title" over "---" is an h2, as in any Markdown), and a
// `---` inside a fenced code block is code. The LiveWorker (host.ts) and the page both read decks with these.

import { markOf } from "alto-ui/as-seen";
import { tooMuch } from "alto-ui/markdown-limits";
import { Lexer, Parser } from "marked";

interface Slide {
  /** The slide's Markdown, without the blank lines around it. */
  text: string;
  /** Where the slide's part of the deck starts and ends (its separators not included), as offsets in the deck. */
  from: number;
  to: number;
}

/** What goes between two slides when a slide is added. */
export const SEPARATOR = "\n\n---\n\n";

interface Fence {
  mark: string;
  indent: number;
}

const OPEN = /^( {0,3}(?:(?:[-*+]|\d{1,9}[.)]) {1,4})*)(`{3,}|~{3,})/;
/** A list item's marker, up to where its text starts. */
const ITEM = /^ {0,3}(?:[-*+]|\d{1,9}[.)])(?: {1,4}(?=[^ ])| |$)/;
const RULE = /^ {0,3}([-*_])(?: *\1){2,} *$/;
const CLOSE = /^( *)(`{3,}|~{3,})\s*$/;
const BREAK = /^---[ \t]*$/;
const EOL = /\r\n?|\n/;

/** `line` with its tabs as spaces: Markdown counts indentation in columns, including the space after a list marker. */
const columns = (line: string) => (line.includes("\t") ? line.split("\t").reduce((left, right) => left + " ".repeat(4 - (left.length % 4)) + right) : line);

/** The open code fence that `line` is still under: one in a list item ends with the item, at a line indented less than the item's text. */
function fenceAt(fence: Fence | undefined, line: string): Fence | undefined {
  if (!fence?.indent || !line.trim()) return fence;
  return columns(line).search(/[^ ]/) < fence.indent ? undefined : fence;
}

/** The code fence open after `line`, given the one open before it (undefined: none): split and titleOf both read code this way. */
function fenceAfter(fence: Fence | undefined, line: string): Fence | undefined {
  if (!line.includes("```") && !line.includes("~~~")) return fence;
  line = columns(line);
  if (fence) {
    const close = CLOSE.exec(line);
    if (!close || !close[2].startsWith(fence.mark)) return fence;
    // A closing fence can be indented up to three spaces past the start of the list item's content. People also leave it at the margin.
    return close[1].length - fence.indent <= 3 ? undefined : fence;
  }
  const open = OPEN.exec(line);
  if (!open) return;
  const [start, prefix, mark] = open;
  // A backtick fence's info string has no backtick: ```sum``` on its own line is inline code, as Markdown renders it.
  if (mark[0] === "`" && line.includes("`", start.length)) return;
  return { mark, indent: prefix.trim() ? prefix.length : 0 };
}

/**
 * Whether `mark`'s code block, open at a break in a list item whose text starts at `item`, is closed after it (from line
 * `at`): its next fence is a bare one, indented as the item's text is. Another list's start left of that text says that
 * the item, and so the block, is over.
 */
function closesIn(item: number, mark: string, lines: readonly string[], at: number): boolean {
  for (let i = at; i < lines.length; i++) {
    const text = columns(lines[i]!);
    const start = text.search(/[^ ]/);
    if (start < item && ITEM.test(text)) return false;
    if (text.startsWith(mark, start)) return start >= item && CLOSE.test(text);
  }
  return false;
}

export const trimLeadingBlankLines = (text: string) => text.replace(/^(?:[ \t]*[\r\n])+/, "");
const tidy = (text: string) => trimLeadingBlankLines(text).trimEnd();

/** The deck's slides (split), and whether a code block is open at its end. */
function read(deck: string): { slides: Slide[]; open: boolean } {
  const slides: Slide[] = [];
  let from = 0;
  let fence: Fence | undefined;
  /** Where the text of the list item we are in starts (the outermost), or 0. While a fence is open, the item it opened in. */
  let item = 0;
  /** Whether the open fence is closed in its item, once a break asked. */
  let closes: boolean | undefined;
  let blank = true;
  let at = 0;
  const lines = deck.split(EOL);
  for (const [i, line] of lines.entries()) {
    // The tools splice the original deck, where a CRLF takes two characters.
    const end = at + line.length;
    const next = Math.min(end + (deck.startsWith("\r\n", end) ? 2 : 1), deck.length);
    if (line.trim()) {
      const text = columns(line);
      if (text.search(/[^ ]/) < item) {
        // In an open fence, only one that can't close it tells that the item is over: people don't always indent the code in one.
        const other = fence && OPEN.test(text) && fenceAfter(fence, line);
        if (other) fence = undefined;
        if (!fence) item = 0;
      }
      if (!fence) {
        closes = undefined;
        if (!item && !RULE.test(text)) item = ITEM.exec(text)?.[0].length ?? 0;
      }
    }
    fence = fenceAfter(fence, line);
    // A break ends a list, and with it the code block somebody left open in its item.
    if (blank && BREAK.test(line) && (!fence || (item && !(closes ??= closesIn(item, fence.mark, lines, i + 1))))) {
      fence = undefined;
      item = 0;
      slides.push({ text: tidy(deck.slice(from, at)), from, to: at });
      from = next;
    }
    blank = !line.trim();
    at = next;
  }
  slides.push({ text: tidy(deck.slice(from)), from, to: deck.length });
  return { slides, open: !!fence };
}

/**
 * The deck's slides, in order. A deck with no text has none; a separator with nothing after it makes an empty slide. Read
 * by the line, not by a Markdown parser: the page draws each slide on its own, and a parser given the whole deck takes
 * every slide after an unclosed `<!--`, or after a closing fence that isn't indented as its list is, into one.
 */
export const split = (deck: string): Slide[] => (deck.trim() ? read(deck).slides : []);

/**
 * Whether a slide's code block is still open at its end, as split reads it or as Markdown does. Split takes a closing
 * fence that isn't indented as its list is; in Markdown that one opens a block, and the page draws the rest as code.
 */
export function leftOpen(slide: string): boolean {
  if (read(slide).open) return true;
  if (tooMuch(slide)) return false;
  // A block open at the end takes in a rule put after it.
  return new Lexer({ gfm: true }).blockTokens(`${slide.replace(/\r\n?/g, "\n")}\n\n---`).at(-1)?.type === "code";
}

/**
 * A `rev` for each slide, for an agent that changes or removes one by its number: the number alone may be another slide's
 * by then. It is its text's (all there is of a slide: its look and its pictures are in there), so it stays as others
 * change. Slides with the same text are told apart by nothing but where they are, so theirs goes with the deck's revision.
 */
export function slideRevs(slides: readonly Slide[], deck: number): string[] {
  const often = new Map<string, number>();
  for (const { text } of slides) often.set(text, (often.get(text) ?? 0) + 1);
  return slides.map(({ text }) => (often.get(text)! > 1 ? markOf([text, deck]) : markOf(text)));
}

/** The index of the slide that the deck's character at `offset` (a caret) is in. */
export function slideAt(slides: readonly Slide[], offset: number): number {
  let index = 0;
  slides.forEach((slide, i) => {
    if (slide.from <= offset) index = i;
  });
  return index;
}

const ATX = /^ {0,3}#{1,6}[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/;
const UNDERLINE = /^ {0,3}(?:=+|-+)[ \t]*$/;
/** A line that starts a block other than a paragraph, so an underline under it isn't a heading's. */
const NOT_PARAGRAPH = /^ {0,3}(?:[-*+][ \t]|\d+[.)][ \t]|[>|#])/;

const parser = new Parser();

/** Read the link's words and keep punctuation inside code, even where it would otherwise be Markdown. */
function plain(heading: string): string | undefined {
  if (tooMuch(heading)) return undefined;
  return parser.parseInline(Lexer.lexInline(heading), parser.textRenderer).trim() || undefined;
}

/** The slide's first heading (`# Title`, or `Title` over `===` or `---`), as plain text, or undefined. */
export function titleOf(slide: string): string | undefined {
  let fence: Fence | undefined;
  let paragraph: string[] = [];
  for (const raw of slide.split(EOL)) {
    const inCode = fenceAt(fence, raw);
    fence = fenceAfter(inCode, raw);
    if (inCode || fence) {
      paragraph = [];
      continue;
    }
    // ATX backtracks quadratically on a long run of spaces.
    const line = raw.slice(0, 500);
    const heading = ATX.exec(line)?.[1] ?? (paragraph.length && UNDERLINE.test(line) ? paragraph.join(" ") : undefined);
    if (heading) return plain(heading);
    paragraph = line.trim() && !NOT_PARAGRAPH.test(line) ? [...paragraph, line.trim()] : [];
  }
  return undefined;
}

/**
 * A title slide: an h1, then at most two more lines of plain text (a subtitle, a name, a date), and nothing else. The
 * page centers it; every other slide reads from the top left.
 */
export function isTitle(slide: string): boolean {
  if (tooMuch(slide)) return false;
  const blocks = new Lexer({ gfm: true }).blockTokens(slide.replace(/\r\n?/g, "\n"));
  const [heading, ...body] = blocks.filter((block) => block.type !== "space");
  if (heading?.type !== "heading" || heading.depth !== 1 || !heading.text) return false;
  if (body.some((block) => block.type !== "paragraph")) return false;
  const lines = body.flatMap((block) => block.raw.trimEnd().split("\n"));
  return lines.length <= 2 && lines.every((line) => !/^ {0,3}(?:\||!\[)/.test(line));
}
