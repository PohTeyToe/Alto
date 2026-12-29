// A Markdown heading as plain words, for a title: Markdown's and Slides' pages, and Slides' LiveWorker, which has no
// document to ask.
import { characterEntities } from "character-entities";
import { Parser, TextRenderer, type Token } from "marked";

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

/** The words of a heading's inline tokens (a Lexer's inlineTokens), on one line; "" when it has none. */
export const headingWords = (tokens: Token[]): string => parser.parseInline(tokens, words).replace(/\s+/g, " ").trim();
