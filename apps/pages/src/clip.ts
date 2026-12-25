// Blocks in and out as text: lines of Markdown pasted alone read as blocks, and blocks written as Markdown and as HTML,
// for a copy of whole blocks and for Copy as Markdown. What is pasted with its HTML is Lexical's to read (editor.ts).
import { CODES, LISTS, MAX, type Block, type Kind } from "../backend/src/doc";
import { BIT, fromMarkdown, plain, toMarkdown, type Run } from "./inline";

/** A block with no id yet. */
export type Loose = Omit<Block, "id">;

const loose = (kind: Kind, runs: Run[], more: { checked?: boolean; indent?: number } = {}): Loose => ({
  kind,
  text: CODES.includes(kind) ? plain(runs) : kind === "divider" ? "" : toMarkdown(runs),
  ...(kind === "todo" && more.checked && { checked: true as const }),
  ...(LISTS.includes(kind) && more.indent && { indent: Math.min(more.indent, MAX.indent) }),
});

/** Whether a fence's first line says that what it holds is a sandbox: the word after its ticks, alone or after a language. */
export const fenceKind = (line: string): Kind => (/^\s*```.*\bsandbox\s*$/.test(line) ? "sandbox" : "code");

/** Copied text as blocks, a line each, read as Markdown: "# ", "- ", "1. ", "- [ ] ", "> ", a fence of ``` and "---". */
export function fromText(text: string): Loose[] {
  const out: Loose[] = [];
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (/^\s*```/.test(line)) {
      const close = lines.findIndex((l, j) => j > i && /^\s*```\s*$/.test(l));
      if (close > 0) {
        out.push({ kind: fenceKind(line), text: lines.slice(i + 1, close).join("\n") });
        i = close;
        continue;
      }
    }
    if (!line.trim()) continue;
    const row = /^(\s*)(?:([-*+])|(\d+)[.)])\s+(?:\[([ xX])\]\s+)?(.*)$/.exec(line);
    const head = /^(#{1,6})\s+(.*)$/.exec(line);
    const quote = /^>\s?(.*)$/.exec(line);
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) out.push({ kind: "divider", text: "" });
    else if (head) out.push(loose((["h1", "h2", "h3"] as const)[Math.min(head[1]!.length, 3) - 1]!, fromMarkdown(head[2]!)));
    else if (row) out.push(loose(row[4] ? "todo" : row[3] ? "number" : "bullet", fromMarkdown(row[5]!), { checked: row[4]?.toLowerCase() === "x", indent: Math.floor(row[1]!.replace(/\t/g, "  ").length / 2) }));
    else if (quote) out.push(loose("quote", fromMarkdown(quote[1]!)));
    else out.push(loose("text", fromMarkdown(line.trim())));
  }
  return out;
}

const PREFIX: Record<Kind, string> = { text: "", h1: "# ", h2: "## ", h3: "### ", bullet: "- ", number: "1. ", todo: "- [ ] ", quote: "> ", code: "", sandbox: "", divider: "---" };

/** Blocks as Markdown, a line each, with an empty line between those that aren't rows of one list. */
export function toText(blocks: Loose[]): string {
  return blocks
    .map((b, i) => {
      // A sandbox is a fence of HTML that says so, which this app reads back as one and any other reads as code.
      const line = CODES.includes(b.kind) ? `\`\`\`${b.kind === "sandbox" ? "html sandbox" : ""}\n${b.text}\n\`\`\`` : "  ".repeat(b.indent ?? 0) + (b.checked ? "- [x] " : PREFIX[b.kind]) + b.text;
      const next = blocks[i + 1];
      return line + (!next ? "" : LISTS.includes(b.kind) && LISTS.includes(next.kind) ? "\n" : "\n\n");
    })
    .join("");
}

const TAG: Record<number, string> = { [BIT.bold]: "strong", [BIT.italic]: "em", [BIT.underline]: "u", [BIT.strike]: "s", [BIT.code]: "code" };
const safe = (text: string) => text.replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]!);

function inlineHtml(b: Loose): string {
  return fromMarkdown(b.text)
    .map((run) => {
      let html = safe(run.text).replace(/\n/g, "<br>");
      for (const [bit, tag] of Object.entries(TAG)) if (run.marks & Number(bit)) html = `<${tag}>${html}</${tag}>`;
      return run.href ? `<a href="${safe(run.href)}">${html}</a>` : html;
    })
    .join("");
}

/** Blocks as HTML: rows of a list in their `ul` or `ol`, one inside another where set in. */
export function toHtml(blocks: Loose[]): string {
  let out = "";
  /** The lists that are open, outermost first. */
  const open: string[] = [];
  const shut = (to: number) => {
    while (open.length > to) out += `</${open.pop()}>`;
  };
  for (const b of blocks) {
    if (LISTS.includes(b.kind)) {
      const tag = b.kind === "number" ? "ol" : "ul";
      const depth = (b.indent ?? 0) + 1;
      shut(depth);
      if (open.length === depth && open[depth - 1] !== tag) shut(depth - 1);
      while (open.length < depth) out += `<${open[open.push(tag) - 1]}>`;
      out += `<li>${b.kind === "todo" ? `<input type="checkbox"${b.checked ? " checked" : ""} disabled> ` : ""}${inlineHtml(b)}</li>`;
      continue;
    }
    shut(0);
    if (b.kind === "divider") out += "<hr>";
    else if (CODES.includes(b.kind)) out += `<pre><code>${safe(b.text)}</code></pre>`;
    else if (b.kind === "quote") out += `<blockquote>${inlineHtml(b)}</blockquote>`;
    else out += `<${b.kind === "text" ? "p" : b.kind}>${inlineHtml(b)}</${b.kind === "text" ? "p" : b.kind}>`;
  }
  shut(0);
  return out;
}

/** Blocks as plain text, a line each: no marks on the words, a list's rows with a dot, their number or a box, set in as they are. */
export function toPlain(blocks: Loose[]): string {
  /** The number the next numbered row gets, for each depth. */
  const counts: number[] = [];
  return blocks
    .map((b) => {
      const depth = b.indent ?? 0;
      if (b.kind === "number") {
        counts[depth] = (counts[depth] ?? 0) + 1;
        counts.length = depth + 1;
      } else counts.length = LISTS.includes(b.kind) ? Math.min(counts.length, depth) : 0;
      const mark = b.kind === "bullet" ? "\u2022 " : b.kind === "number" ? `${counts[depth]}. ` : b.kind === "todo" ? (b.checked ? "[x] " : "[ ] ") : "";
      return b.kind === "divider" ? "\u2014\u2014\u2014" : "  ".repeat(depth) + mark + (CODES.includes(b.kind) ? b.text : plain(fromMarkdown(b.text)));
    })
    .join("\n");
}

/** A page as an HTML document that reads well opened by itself: its title, then its blocks (toHtml). */
export function toDocument(title: string, blocks: Loose[]): string {
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${safe(title)}</title>
<style>
  body { max-width: 720px; margin: 48px auto; padding: 0 24px; font: 16px/1.6 system-ui, sans-serif; color: #171717; }
  blockquote { margin: 0; padding-left: 14px; border-left: 2px solid currentColor; }
  pre { padding: 12px 16px; border-radius: 12px; background: #f3f3f3; overflow-x: auto; }
  li:has(> input) { list-style: none; margin-left: -1.4em; }
</style>
<h1>${safe(title)}</h1>
${toHtml(blocks)}
</html>
`;
}
