// A Markdown heading as plain words, for a title: Markdown's and Slides' pages, and Slides' LiveWorker, which has no
// document to ask.
import { characterEntities } from "character-entities";
import { Parser, TextRenderer, type Lexer } from "marked";

/** marked leaves character references as written: by the table, since a LiveWorker has no document. */
const named = (text: string) =>
  text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(\w+));/gi, (as, ten?: string, hex?: string, name?: string) => {
    if (name) return Object.hasOwn(characterEntities, name) ? characterEntities[name]! : as;
    const code = ten ? Number(ten) : parseInt(hex!, 16);
    return code && code <= 0x10ffff ? String.fromCodePoint(code) : as;
  });
/** A heading's words, without its marks. In code a character's name stays as it is written. */
class Words extends TextRenderer {
  text({ text }: { text: string }) {
    return named(text);
  }
  br() {
    return " ";
  }
}
const parser = new Parser();
const words = new Words();

/** How much of a heading is read: far more than a title shows, and little enough for marked, which reads marks inside marks by calling itself. */
const SOURCE_MAX = 2000;
/** The address of a picture written into the text: longer than any words, so it goes before the text is cut. */
const PICTURE = /([(<])data:image\/[\w.+;=-]*,[^\s)>]*/gi;

/** The words of a heading's `text`, on one line, read by the `lexer` that found it; "" when it has none. */
export function headingWords(lexer: Lexer, text: string): string {
  // An address that a cut left open, here or before, is ended: it would be read as words.
  const source = text.replace(PICTURE, "$1data:").slice(0, SOURCE_MAX).replace(/\]\([^)]*$/, "](#)");
  let title: string;
  try {
    title = parser.parseInline(lexer.inlineTokens(source), words);
  } catch {
    // It can't be read: as it is written, without its marks and addresses.
    title = source.replace(/!?\[|\]\([^)]*\)?|[\]*_~`]/g, "");
  }
  return title.replace(/\s+/g, " ").trim();
}
