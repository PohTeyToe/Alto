// Blocks in and out of the clipboard: what was copied elsewhere read as blocks (its HTML, else its text as Markdown),
// and blocks written as both, so a copy pasted back is the same and one pasted elsewhere reads well.
import { LISTS, MAX, type Block, type Kind } from "../backend/src/doc";
import { BIT, fromMarkdown, linkOf, plain, tidy, toMarkdown, type Run } from "./inline";

/** A block with no id yet. */
export type Loose = Omit<Block, "id">;

const loose = (kind: Kind, runs: Run[], more: { checked?: boolean; indent?: number } = {}): Loose => ({
  kind,
  text: kind === "code" ? plain(runs) : kind === "divider" ? "" : toMarkdown(runs),
  ...(kind === "todo" && more.checked && { checked: true as const }),
  ...(LISTS.includes(kind) && more.indent && { indent: Math.min(more.indent, MAX.indent) }),
});

/** Runs without the space at either end. */
function trimmed(runs: Run[]): Run[] {
  const out = tidy(runs);
  if (out[0]) out[0].text = out[0].text.trimStart();
  if (out.at(-1)) out.at(-1)!.text = out.at(-1)!.text.trimEnd();
  return tidy(out);
}

const SKIP = new Set(["STYLE", "SCRIPT", "HEAD", "TITLE", "META", "LINK", "TEMPLATE", "NOSCRIPT", "SVG", "IFRAME", "BUTTON", "INPUT", "SELECT", "TEXTAREA"]);
const INLINE = new Set(["A", "ABBR", "B", "BDI", "BDO", "CITE", "CODE", "DEL", "EM", "FONT", "I", "INS", "KBD", "LABEL", "MARK", "Q", "S", "SMALL", "SPAN", "STRIKE", "STRONG", "SUB", "SUP", "TIME", "TT", "U", "VAR"]);
const HEADINGS: Record<string, Kind> = { H1: "h1", H2: "h2", H3: "h3", H4: "h3", H5: "h3", H6: "h3" };

/** Copied HTML as blocks: its headings, lists, to-dos, quotes, code and lines, and the marks and links in them. */
export function fromHtml(html: string): Loose[] {
  const out: Loose[] = [];
  let line: Run[] = [];
  type Around = { kind: Kind; checked?: boolean; indent?: number; marks: number; href?: string; pre?: boolean };
  const end = (around: Around) => {
    const runs = trimmed(line);
    line = [];
    if (runs.length) out.push(loose(around.kind, runs, around));
  };
  const visit = (node: Node, around: Around) => {
    if (node instanceof Text) {
      const text = around.pre ? node.data : node.data.replace(/\s+/g, " ");
      // A space after a space, or at the start of a line, is how the HTML was written, not a space.
      const before = line.at(-1)?.text;
      const kept = !around.pre && (before === undefined || /\s$/.test(before)) ? text.trimStart() : text;
      if (kept) line.push({ text: kept, marks: around.marks, ...(around.href && { href: around.href }) });
      return;
    }
    if (!(node instanceof HTMLElement) || SKIP.has(node.tagName)) return;
    const tag = node.tagName;
    if (tag === "BR") return void line.push({ text: "\n", marks: 0 });
    if (tag === "HR") {
      end(around);
      return void out.push({ kind: "divider", text: "" });
    }
    if (tag === "PRE") {
      end(around);
      const text = node.textContent?.replace(/\n$/, "") ?? "";
      return void (text && out.push({ kind: "code", text }));
    }
    if (INLINE.has(tag)) {
      let marks = around.marks;
      if (tag === "B" || tag === "STRONG") marks |= BIT.bold;
      if (tag === "I" || tag === "EM") marks |= BIT.italic;
      if (tag === "U" || tag === "INS") marks |= BIT.underline;
      if (tag === "S" || tag === "STRIKE" || tag === "DEL") marks |= BIT.strike;
      if (tag === "CODE" || tag === "KBD" || tag === "TT") marks |= BIT.code;
      // Some editors write every mark as a style, and wrap a whole copy in a `b` that says it isn't bold.
      const { fontWeight, fontStyle, textDecorationLine, textDecoration } = node.style;
      if (fontWeight) marks = fontWeight === "bold" || Number(fontWeight) >= 600 ? marks | BIT.bold : marks & ~BIT.bold;
      if (fontStyle) marks = fontStyle === "italic" ? marks | BIT.italic : marks & ~BIT.italic;
      const lines = `${textDecorationLine} ${textDecoration}`;
      if (lines.includes("underline") && tag !== "A") marks |= BIT.underline;
      if (lines.includes("line-through")) marks |= BIT.strike;
      const href = tag === "A" ? linkOf(node.getAttribute("href") ?? "") : undefined;
      return node.childNodes.forEach((child) => visit(child, { ...around, marks, href: href ?? around.href }));
    }
    // Everything else is a block: what was being read ends before it, and what is in it ends with it.
    end(around);
    let inside: Around = { ...around, marks: 0, href: undefined };
    if (tag in HEADINGS) inside = { ...inside, kind: HEADINGS[tag]!, indent: undefined };
    else if (tag === "UL" || tag === "OL") inside = { ...inside, kind: tag === "OL" ? "number" : "bullet", checked: undefined, indent: LISTS.includes(around.kind) ? (around.indent ?? 0) + 1 : 0 };
    else if (tag === "LI") {
      const box = node.querySelector<HTMLInputElement>(":scope > input[type=checkbox], :scope > p > input[type=checkbox], :scope > label > input[type=checkbox]");
      if (box) inside = { ...inside, kind: "todo", checked: box.checked || box.hasAttribute("checked") };
      else if (!LISTS.includes(inside.kind)) inside = { ...inside, kind: "bullet" };
    } else if (tag === "BLOCKQUOTE") inside = { ...inside, kind: "quote", indent: undefined };
    node.childNodes.forEach((child) => visit(child, inside));
    end(inside);
  };
  visit(new DOMParser().parseFromString(html, "text/html").body, { kind: "text", marks: 0 });
  end({ kind: "text", marks: 0 });
  return out;
}

/** Copied text as blocks, a line each, read as Markdown: "# ", "- ", "1. ", "- [ ] ", "> ", a fence of ``` and "---". */
export function fromText(text: string): Loose[] {
  const out: Loose[] = [];
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (/^\s*```/.test(line)) {
      const close = lines.findIndex((l, j) => j > i && /^\s*```\s*$/.test(l));
      if (close > 0) {
        out.push({ kind: "code", text: lines.slice(i + 1, close).join("\n") });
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

const PREFIX: Record<Kind, string> = { text: "", h1: "# ", h2: "## ", h3: "### ", bullet: "- ", number: "1. ", todo: "- [ ] ", quote: "> ", code: "", divider: "---" };

/** Blocks as Markdown, a line each, with an empty line between those that aren't rows of one list. */
export function toText(blocks: Loose[]): string {
  return blocks
    .map((b, i) => {
      const line = b.kind === "code" ? `\`\`\`\n${b.text}\n\`\`\`` : "  ".repeat(b.indent ?? 0) + (b.checked ? "- [x] " : PREFIX[b.kind]) + b.text;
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

/** Blocks as HTML that fromHtml reads back the same: rows of a list in their `ul` or `ol`, one inside another where set in. */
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
    else if (b.kind === "code") out += `<pre><code>${safe(b.text)}</code></pre>`;
    else if (b.kind === "quote") out += `<blockquote>${inlineHtml(b)}</blockquote>`;
    else out += `<${b.kind === "text" ? "p" : b.kind}>${inlineHtml(b)}</${b.kind === "text" ? "p" : b.kind}>`;
  }
  shut(0);
  return out;
}
