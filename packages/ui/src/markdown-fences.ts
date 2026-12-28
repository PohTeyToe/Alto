// Whether every fenced code block in a text is closed, as the page's Markdown reads it (markdown.tsx: react-markdown, whose
// parser this is). For a host that takes text from an agent. It is slower than a read by the line: not for typing.
import remarkParse from "remark-parse";
import { unified } from "unified";
import { tooMuch } from "./markdown-limits";

type Node = { type: string; children?: Node[]; position?: { start: { offset?: number }; end: { offset?: number } } };
const parser = unified().use(remarkParse);

/**
 * False when a block runs to the end, or is cut short by a list item that ends: one that began in the item, with its code or
 * its closing fence left of the item's text. Markdown takes that fence for the start of another block.
 */
export function fencesClosed(text: string): boolean {
  if (tooMuch(text)) return true;
  const closed = (node: Node): boolean => {
    if (node.type !== "code") return node.children?.every(closed) ?? true;
    const lines = text.slice(node.position!.start.offset, node.position!.end.offset).split(/\r\n?|\n/);
    const mark = /^(?:`{3,}|~{3,})/.exec(lines[0]!)?.[0];
    // Without a fence it is code by its indentation.
    return !mark || (lines.length > 1 && lines.at(-1)!.replace(/^[\s>]+/, "").startsWith(mark));
  };
  return closed(parser.parse(text) as Node);
}
