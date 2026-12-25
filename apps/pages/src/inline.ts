// A block's words, three ways: the inline Markdown the file keeps (backend/src/doc.ts says which), runs of text with
// their marks, which the editor works on, and the elements a browser shows. A place in a block is an offset in its
// plain text, where a line break counts one.

export const MARKS = ["bold", "italic", "underline", "strike", "code"] as const;
export type Mark = (typeof MARKS)[number];
export const BIT: Record<Mark, number> = { bold: 1, italic: 2, underline: 4, strike: 8, code: 16 };

/** Some text with the same marks all through (BIT, added up) and, in a link, where it goes. */
export type Run = { text: string; marks: number; href?: string };

export const plain = (runs: Run[]): string => runs.map((r) => r.text).join("");
export const length = (runs: Run[]): number => runs.reduce((n, r) => n + r.text.length, 0);

/** The same runs with neighbours that are alike put together, and none empty. */
export function tidy(runs: Run[]): Run[] {
  const out: Run[] = [];
  for (const run of runs) {
    if (!run.text) continue;
    const last = out.at(-1);
    if (last && last.marks === run.marks && last.href === run.href) last.text += run.text;
    else out.push({ ...run });
  }
  return out;
}

/** The runs from `from` to `to`. */
export function slice(runs: Run[], from: number, to = Infinity): Run[] {
  const out: Run[] = [];
  let at = 0;
  for (const run of runs) {
    const a = Math.max(from - at, 0);
    const b = Math.min(to - at, run.text.length);
    if (a < b) out.push({ ...run, text: run.text.slice(a, b) });
    at += run.text.length;
  }
  return out;
}

/** The runs with `change` made to those from `from` to `to`. */
export function restyle(runs: Run[], from: number, to: number, change: (run: Run) => Run): Run[] {
  return tidy([...slice(runs, 0, from), ...slice(runs, from, to).map(change), ...slice(runs, to)]);
}

/** The marks and link a letter typed at `at` takes: those of the letter before it, or at a start the one after. */
export function styleAt(runs: Run[], at: number): { marks: number; href?: string } {
  const [run] = at > 0 ? slice(runs, at - 1, at) : slice(runs, 0, 1);
  return { marks: run?.marks ?? 0, href: run?.href };
}

/** The link around `at`, if it is in one: where it starts and ends. */
export function linkAt(runs: Run[], at: number): { from: number; to: number; href: string } | undefined {
  let start = 0;
  let found: { from: number; to: number; href: string } | undefined;
  for (const run of runs) {
    const end = start + run.text.length;
    if (run.href && found?.href === run.href && found.to === start) found.to = end;
    else if (found && at >= found.from && at <= found.to) return found;
    else found = run.href ? { from: start, to: end, href: run.href } : undefined;
    start = end;
  }
  return found && at >= found.from && at <= found.to ? found : undefined;
}

/** A link a page may hold: http, https or mailto, with https put before a bare address. Undefined for anything else. */
export function linkOf(typed: string): string | undefined {
  const text = typed.trim();
  if (!text || /\s/.test(text)) return undefined;
  const href = /^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`;
  // A ")" would end the link where Markdown writes it.
  return /^(https?:\/\/|mailto:)[^\s]+$/i.test(href) && href.length <= 2000 ? href.replace(/\)/g, "%29") : undefined;
}

// Markdown

type Token = { t: "text"; s: string } | { t: "code"; s: string } | { t: "**"; open: boolean; close: boolean } | { t: "*"; open: boolean; close: boolean } | { t: "~~" } | { t: "<u>" } | { t: "</u>" } | { t: "[" } | { t: "]("; href: string };

const space = (ch: string | undefined) => ch === undefined || /\s/.test(ch);

function tokens(md: string): Token[] {
  const out: Token[] = [];
  const text = (s: string) => {
    const last = out.at(-1);
    if (last?.t === "text") last.s += s;
    else out.push({ t: "text", s });
  };
  for (let i = 0; i < md.length; ) {
    const ch = md[i]!;
    if (ch === "\\" && i + 1 < md.length && "\\*~`[]<".includes(md[i + 1]!)) {
      text(md[i + 1]!);
      i += 2;
    } else if (ch === "`") {
      // A code's words are plain, but for a backslash before a backtick or another backslash.
      let s = "";
      let j = i + 1;
      for (; j < md.length && md[j] !== "`"; j++) {
        if (md[j] === "\\" && (md[j + 1] === "`" || md[j + 1] === "\\")) j++;
        s += md[j];
      }
      if (j < md.length && s) out.push({ t: "code", s });
      else text(md.slice(i, j + 1));
      i = j + 1;
    } else if (ch === "*") {
      const n = md[i + 1] === "*" ? 2 : 1;
      // It opens before a word and closes after one: "2 * 3" is a star.
      out.push({ t: n === 2 ? "**" : "*", open: !space(md[i + n]), close: !space(md[i - 1]) });
      i += n;
    } else if (md.startsWith("~~", i)) {
      out.push({ t: "~~" });
      i += 2;
    } else if (md.startsWith("<u>", i)) {
      out.push({ t: "<u>" });
      i += 3;
    } else if (md.startsWith("</u>", i)) {
      out.push({ t: "</u>" });
      i += 4;
    } else if (ch === "[") {
      out.push({ t: "[" });
      i++;
    } else if (md.startsWith("](", i)) {
      const end = md.indexOf(")", i + 2);
      const href = end < 0 ? undefined : linkOf(md.slice(i + 2, end));
      if (href) out.push({ t: "](", href });
      else text(ch);
      i = href ? end + 1 : i + 1;
    } else {
      text(ch);
      i++;
    }
  }
  return out;
}

/** A block's inline Markdown as runs. A mark with no end is the characters it was written with. */
export function fromMarkdown(md: string): Run[] {
  const all = tokens(md);
  const runs: Run[] = [];
  let marks = 0;
  let href: string | undefined;
  const add = (text: string, more = 0) => runs.push({ text, marks: marks | more, ...(href && { href }) });
  const later = (i: number, fits: (t: Token) => boolean) => all.slice(i + 1).some(fits);
  all.forEach((token, i) => {
    if (token.t === "text") add(token.s);
    else if (token.t === "code") add(token.s, BIT.code);
    else if (token.t === "**" || token.t === "*") {
      const bit = token.t === "**" ? BIT.bold : BIT.italic;
      if (marks & bit ? token.close : token.open && later(i, (t) => t.t === token.t && t.close)) marks ^= bit;
      else add(token.t);
    } else if (token.t === "~~") {
      if (marks & BIT.strike || later(i, (t) => t.t === "~~")) marks ^= BIT.strike;
      else add("~~");
    } else if (token.t === "<u>") {
      if (!(marks & BIT.underline) && later(i, (t) => t.t === "</u>")) marks |= BIT.underline;
      else add("<u>");
    } else if (token.t === "</u>") {
      if (marks & BIT.underline) marks &= ~BIT.underline;
      else add("</u>");
    } else if (token.t === "[") {
      // A link's words hold no other link: its end is the first one after it.
      const end = all.slice(i + 1).find((t) => t.t === "[" || t.t === "](");
      if (!href && end?.t === "](") href = end.href;
      else add("[");
    } else if (href) href = undefined;
    else add(`](${token.href})`);
  });
  return tidy(runs);
}

const escaped = (text: string) => text.replace(/[\\*~`[\]]|<(?=\/?u>)/g, "\\$&");

/** Runs as a block's inline Markdown. Bold and italic end at a word, so the space at either end of one is outside it. */
export function toMarkdown(runs: Run[]): string {
  const letters = tidy(runs).flatMap((run) => [...run.text].map((ch) => ({ ch, marks: run.marks, href: run.href })));
  for (const bit of [BIT.bold, BIT.italic]) {
    for (let i = 0; i < letters.length; ) {
      if (!(letters[i]!.marks & bit) || letters[i]!.marks & BIT.code) {
        i++;
        continue;
      }
      let end = i;
      while (end < letters.length && letters[end]!.marks & bit) end++;
      let a = i;
      let b = end;
      while (a < b && space(letters[a]!.ch)) letters[a++]!.marks &= ~bit;
      while (b > a && space(letters[b - 1]!.ch)) letters[--b]!.marks &= ~bit;
      i = end;
    }
  }
  let out = "";
  let marks = 0;
  let href: string | undefined;
  /** What ends and begins between two letters: the link's end, then the marks, then a link's start. */
  const turn = (next: number, to: string | undefined) => {
    const changed = marks ^ next;
    const close = (changed & marks & BIT.strike ? "~~" : "") + (changed & marks & BIT.underline ? "</u>" : "") + (changed & marks & BIT.italic ? "*" : "") + (changed & marks & BIT.bold ? "**" : "");
    const open = (changed & next & BIT.bold ? "**" : "") + (changed & next & BIT.italic ? "*" : "") + (changed & next & BIT.underline ? "<u>" : "") + (changed & next & BIT.strike ? "~~" : "");
    out += (href && to !== href ? `](${href})` : "") + close + open + (to && to !== href ? "[" : "");
    marks = next;
    href = to;
  };
  for (let i = 0; i < letters.length; ) {
    const { marks: now, href: to } = letters[i]!;
    turn(now & ~BIT.code, to);
    let end = i;
    while (end < letters.length && letters[end]!.marks === now && letters[end]!.href === to) end++;
    const text = letters.slice(i, end).map((l) => l.ch).join("");
    out += now & BIT.code ? `\`${text.replace(/[\\`]/g, "\\$&")}\`` : escaped(text);
    i = end;
  }
  turn(0, undefined);
  return out;
}

// Elements

const TAGS: [number, string][] = [[BIT.code, "code"], [BIT.bold, "strong"], [BIT.italic, "em"], [BIT.underline, "u"], [BIT.strike, "s"]];

/**
 * Runs as nodes. A line break is a `br`, and a block that is empty or ends in one gets one more, which holds the line
 * open for the caret and is not text (leaves() leaves it out).
 */
export function toNodes(runs: Run[]): DocumentFragment {
  const out = document.createDocumentFragment();
  let link: HTMLElement | undefined;
  for (const run of tidy(runs)) {
    if (!run.href) link = undefined;
    else if (link?.dataset.href !== run.href) {
      link = document.createElement("a");
      link.dataset.href = run.href;
      link.setAttribute("role", "link");
      out.append(link);
    }
    let into: Node = link ?? out;
    for (const [bit, tag] of TAGS) if (run.marks & bit) into = into.appendChild(document.createElement(tag));
    run.text.split("\n").forEach((line, i) => {
      if (i) into.appendChild(document.createElement("br"));
      if (line) into.appendChild(document.createTextNode(line));
    });
  }
  const text = plain(runs);
  if (!text || text.endsWith("\n")) out.append(document.createElement("br"));
  return out;
}

/** What a browser's own editing leaves around text: its tag, or the style it wrote. */
function marksOf(el: HTMLElement, marks: number): number {
  const tag = el.tagName;
  if (tag === "B" || tag === "STRONG") marks |= BIT.bold;
  if (tag === "I" || tag === "EM") marks |= BIT.italic;
  if (tag === "U") marks |= BIT.underline;
  if (tag === "S" || tag === "STRIKE" || tag === "DEL") marks |= BIT.strike;
  if (tag === "CODE") marks |= BIT.code;
  const { fontWeight, fontStyle, textDecorationLine } = el.style;
  if (fontWeight) marks = fontWeight === "bold" || Number(fontWeight) >= 600 ? marks | BIT.bold : marks & ~BIT.bold;
  if (fontStyle) marks = fontStyle === "italic" ? marks | BIT.italic : marks & ~BIT.italic;
  if (textDecorationLine.includes("underline")) marks |= BIT.underline;
  if (textDecorationLine.includes("line-through")) marks |= BIT.strike;
  return marks;
}

/** A block's text nodes and line breaks, in order, without the last `br` that only holds a line open. */
function leaves(block: HTMLElement): (Text | HTMLBRElement)[] {
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, (node) => (node instanceof Text || node instanceof HTMLBRElement ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP));
  const out: (Text | HTMLBRElement)[] = [];
  while (walker.nextNode()) out.push(walker.currentNode as Text | HTMLBRElement);
  if (out.at(-1) instanceof HTMLBRElement) out.pop();
  return out;
}

/** A block's element read back as runs, after the browser changed it. */
export function fromNodes(block: HTMLElement): Run[] {
  const runs: Run[] = [];
  for (const leaf of leaves(block)) {
    let marks = 0;
    let href: string | undefined;
    const around: HTMLElement[] = [];
    for (let el = leaf.parentElement; el && el !== block; el = el.parentElement) around.unshift(el);
    for (const el of around) {
      marks = marksOf(el, marks);
      href = el.dataset.href ?? href;
    }
    // A space the browser kept from folding is a space.
    runs.push({ text: leaf instanceof Text ? leaf.data.replace(/\u00a0/g, " ") : "\n", marks, ...(href && { href }) });
  }
  return tidy(runs);
}

/** How far into a block's text a place in its element is. */
export function offsetOf(block: HTMLElement, node: Node, offset: number): number {
  const before = document.createRange();
  before.setStart(block, 0);
  before.setEnd(node, offset);
  let n = 0;
  for (const leaf of leaves(block)) {
    if (leaf === node) return n + offset;
    const [inside, end] = leaf instanceof Text ? [leaf, leaf.length] : [leaf.parentNode!, [...leaf.parentNode!.childNodes].indexOf(leaf) + 1];
    if (before.comparePoint(inside, end) > 0) break;
    n += leaf instanceof Text ? leaf.length : 1;
  }
  return n;
}

/** The place in a block's element that is `offset` into its text: at the end of what comes before, so typing goes on in it. */
export function pointAt(block: HTMLElement, offset: number): [Node, number] {
  let n = 0;
  for (const leaf of leaves(block)) {
    if (leaf instanceof Text) {
      if (offset <= n + leaf.length) return [leaf, offset - n];
      n += leaf.length;
    } else {
      if (offset <= n) return [leaf.parentNode!, [...leaf.parentNode!.childNodes].indexOf(leaf)];
      n++;
    }
  }
  // After everything: before the `br` that holds the last line open, or in an element with nothing in it.
  const last = block.lastChild;
  return last instanceof HTMLBRElement ? [block, block.childNodes.length - 1] : [block, block.childNodes.length];
}
