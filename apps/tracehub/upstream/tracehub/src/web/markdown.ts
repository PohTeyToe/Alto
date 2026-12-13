// A copy of assistant-ui/tracehub tracehub/src/web/markdown.ts at 730b10940fcf429da6a6eca06c324b1a1a9d24f2: change it there, then pnpm tracehub:sync.
import { escapeHtml } from "./html.js";

const FENCE = /^\s*```/;
const HEADING = /^(#{1,6})\s+(.*)$/;
const ITEM = /^(\s*)(?:[-*]|(\d+)\.)\s+(.*)$/;
const QUOTE = /^\s*>\s?(.*)$/;
const RULE = /^\s*([-*_])(\s*\1){2,}\s*$/;
const TABLE_ROW = /^\s*\|.*\|\s*$/;
const TABLE_RULE = /^\s*\|(\s*:?-+:?\s*\|)+\s*$/;
const LINK =
  /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<\0]*[^\s<\0.,;:!?)\]])/g;

function link(href: string, text: string): string {
  return `<a href="${href}" rel="noreferrer">${text}</a>`;
}

// *Italic* or _italic_, not inside a word or a path (snake_case and
// a/_b_/c stay as they are).
const EM = /(^|[^\w*/])([*_])(?![\s*_])(.+?)(?<![\s*_])\2(?![\w*/])/g;

// Italics only in text, never inside a tag (a link's href).
const italics = (html: string) =>
  html
    .split(/(<[^>]*>)/)
    .map((part, i) => (i % 2 ? part : part.replace(EM, "$1<i>$3</i>")))
    .join("");

// Code spans are kept as they are, and set aside while the rest gets bold
// and italic text and links, so either may hold code.
function inline(text: string): string {
  const codes: string[] = [];
  const html = escapeHtml(text)
    .replace(/`([^`]+)`/g, (_, code: string) => `\0${codes.push(code) - 1}\0`)
    .replace(LINK, (_, label, href, bare) => link(href ?? bare, label ?? bare))
    .replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
  return italics(html).replace(
    /\0(\d+)\0/g,
    (_, n: string) => `<code>${codes[Number(n)]}</code>`,
  );
}

function cells(row: string): string[] {
  return row
    .trim()
    .slice(1, -1)
    .split("|")
    .map((cell) => cell.trim());
}

// A table: its head, the rule under it, then its rows.
function tableHtml(rows: string[]): string {
  const [head, , ...body] = rows.map(cells);
  const row = (tag: string, values: string[]) =>
    `<tr>${values.map((v) => `<${tag}>${inline(v)}</${tag}>`).join("")}</tr>`;
  return (
    `<div class="table-wrap"><table><thead>${row("th", head!)}</thead>` +
    `<tbody>${body.map((values) => row("td", values)).join("")}</tbody></table></div>`
  );
}

interface Item {
  indent: number;
  start?: number;
  text: string;
}

// A list and the lists nested in it: an item indented further than the
// one above it starts a list inside that one.
function listHtml(lines: string[]): string {
  const items: Item[] = lines.map((line) => {
    const [, space, n, text] = ITEM.exec(line)!;
    const indent = space!.replace(/\t/g, "    ").length;
    return n === undefined
      ? { indent, text: text! }
      : { indent, start: Number(n), text: text! };
  });
  let i = 0;
  const list = (indent: number): string => {
    const first = items[i]!;
    const tag = first.start === undefined ? "ul" : "ol";
    const start =
      first.start !== undefined && first.start !== 1
        ? ` start="${first.start}"`
        : "";
    let rows = "";
    while (i < items.length && items[i]!.indent >= indent) {
      const item = items[i++]!;
      let row = inline(item.text);
      if (i < items.length && items[i]!.indent > item.indent)
        row += list(items[i]!.indent);
      rows += `<li>${row}</li>`;
    }
    return `<${tag}${start}>${rows}</${tag}>`;
  };
  let html = "";
  while (i < items.length) html += list(items[i]!.indent);
  return html;
}

// The markdown an agent writes, as HTML: headings, nested lists, quotes,
// rules, tables, code, bold and italic text and links. Everything else is
// text.
export function markdownHtml(text: string): string {
  const lines = text.split("\n");
  const blocks: string[] = [];
  let i = 0;
  const take = (matches: (line: string) => boolean): string[] => {
    const taken: string[] = [];
    while (i < lines.length && matches(lines[i]!)) taken.push(lines[i++]!);
    return taken;
  };

  while (i < lines.length) {
    const line = lines[i]!;
    const heading = HEADING.exec(line);
    if (FENCE.test(line)) {
      i++;
      const code = take((l) => !FENCE.test(l));
      i++;
      blocks.push(`<pre class="code">${escapeHtml(code.join("\n"))}</pre>`);
    } else if (TABLE_ROW.test(line) && TABLE_RULE.test(lines[i + 1] ?? "")) {
      blocks.push(tableHtml(take((l) => TABLE_ROW.test(l))));
    } else if (heading) {
      i++;
      // One heading element, h3, under the page's own; the class keeps
      // its level for its size.
      blocks.push(
        `<h3 class="h${heading[1]!.length}">${inline(heading[2]!)}</h3>`,
      );
    } else if (RULE.test(line)) {
      i++;
      blocks.push("<hr>");
    } else if (ITEM.test(line)) {
      blocks.push(listHtml(take((l) => ITEM.test(l) && !RULE.test(l))));
    } else if (QUOTE.test(line)) {
      const quoted = take((l) => QUOTE.test(l)).map((l) => QUOTE.exec(l)![1]!);
      blocks.push(
        `<blockquote>${markdownHtml(quoted.join("\n"))}</blockquote>`,
      );
    } else if (line.trim()) {
      const isText = (l: string) =>
        l.trim() !== "" &&
        ![FENCE, HEADING, ITEM, QUOTE, RULE, TABLE_ROW].some((re) =>
          re.test(l),
        );
      const text = [lines[i++]!, ...take(isText)];
      blocks.push(`<p>${text.map(inline).join("<br>")}</p>`);
    } else {
      i++;
    }
  }
  return blocks.join("\n");
}
