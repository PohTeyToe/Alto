// The page's blocks as one editable element. The browser does what it does well, typing and deleting inside one block
// and moving the caret; everything that changes more than a block's own text is done here, on the blocks, and drawn
// again: a new block, two joined, a mark, a paste. After each change the editor hands back an Edit (backend/src/doc.ts)
// of what it changed, by block id, so what someone else changed meanwhile stays.
//
// Each block is a `.blk` in the root, its words straight inside it (inline.ts). What marks a row (a bullet, a number, a
// to-do's box) is drawn by styles.css from the block's data attributes, so nothing but words is in the way of the caret.
import { stretch } from "alto-ui/rebase";
import { apply, diff, LISTS, MAX, same, type Block, type Edit, type Kind } from "../backend/src/doc";
import { fromHtml, fromText, toHtml, toText, type Loose } from "./clip";
import { BIT, fromMarkdown, fromNodes, length, linkAt, linkOf, offsetOf, plain, pointAt, restyle, slice, styleAt, tidy, toMarkdown, toNodes, type Mark, type Run } from "./inline";

/** A place in the page: how far into a block's text. */
export type Pos = { id: string; at: number };
export type Sel = { anchor: Pos; focus: Pos };
/** A "/" being typed after: where it is, and what was typed since. */
export type Slash = { id: string; from: number; query: string };
/** What is selected, for the controls: the marks all of it has, its link, and its blocks' kind if they share one. */
export type Chosen = { collapsed: boolean; marks: number; href?: string; kind?: Kind; ids: string[] };

/** The line a page with no blocks shows, so there is somewhere to type. It is kept with the first edit. */
const START: Block = { id: "start", kind: "text", text: "" };
const HEADINGS: readonly Kind[] = ["h1", "h2", "h3"];

const parsed = new WeakMap<Block, Run[]>();
function runsOf(b: Block): Run[] {
  let runs = parsed.get(b);
  if (!runs) parsed.set(b, (runs = b.kind === "divider" ? [] : b.kind === "code" ? tidy([{ text: b.text, marks: 0 }]) : fromMarkdown(b.text)));
  return runs;
}
const len = (b: Block) => length(runsOf(b));
const bare = (runs: Run[]): Run[] => tidy([{ text: plain(runs), marks: 0 }]);
const made = (id: string, kind: Kind, runs: Run[], more: { checked?: boolean; indent?: number } = {}): Block => ({
  id,
  kind,
  text: kind === "divider" ? "" : kind === "code" ? plain(runs) : toMarkdown(runs),
  ...(kind === "todo" && more.checked && { checked: true as const }),
  ...(LISTS.includes(kind) && more.indent ? { indent: Math.min(more.indent, MAX.indent) } : {}),
});
const withRuns = (b: Block, runs: Run[]): Block => made(b.id, b.kind, runs, b);
const retype = (b: Block, kind: Kind): Block => (b.kind === kind ? b : made(b.id, kind, runsOf(b), b));
const caret = (id: string, at: number): Sel => ({ anchor: { id, at }, focus: { id, at } });
const samePos = (a: Pos, b: Pos) => a.id === b.id && a.at === b.at;

/** The blocks with an edit made in them. */
function edited(blocks: Block[], edit: Edit): Block[] {
  const page = { title: "", icon: "", cover: "", coverMotion: false, pinned: false, blocks: Object.fromEntries(blocks.map((b) => [b.id, b])), order: blocks.map((b) => b.id) };
  apply(page, edit);
  return page.order.map((id) => page.blocks[id]!);
}

/** The blocks without what is between two places: the first block's start and the last one's end are one block. */
function cut(blocks: Block[], from: Pos, to: Pos): { blocks: Block[]; at: Pos } {
  const i = blocks.findIndex((b) => b.id === from.id);
  const j = blocks.findIndex((b) => b.id === to.id);
  const first = blocks[i]!;
  const last = blocks[j]!;
  const head = slice(runsOf(first), 0, from.at);
  const tail = slice(runsOf(last), to.at);
  // Several blocks gone whole leave a plain line, not an empty heading.
  const whole = first !== last && !head.length && !tail.length;
  const keep = whole ? made(first.id, "text", []) : first.kind !== "divider" ? first : last.kind !== "divider" ? last : made(first.id, "text", []);
  const merged = withRuns(keep, keep.kind === "code" ? bare([...head, ...tail]) : [...head, ...tail]);
  return { blocks: [...blocks.slice(0, i), merged, ...blocks.slice(j + 1)], at: { id: merged.id, at: length(head) } };
}

/** What typing a block's first characters and a space turns it into. */
const STARTS: [RegExp, Kind, boolean?][] = [
  [/^#$/, "h1"],
  [/^##$/, "h2"],
  [/^###$/, "h3"],
  [/^[-*+]$/, "bullet"],
  [/^\d{1,3}[.)]$/, "number"],
  [/^\[ ?\]$/, "todo"],
  [/^\[x\]$/i, "todo", true],
  [/^>$/, "quote"],
  [/^```$/, "code"],
];
/** What typing a mark's last character makes of the words before it: the mark, and how long its characters are. */
const WRAPS: [RegExp, Mark, number][] = [
  [/`([^`\n]+)`$/, "code", 1],
  [/\*\*([^*\n]+)\*\*$/, "bold", 2],
  [/(?<![*\\])\*([^*\n]+)\*$/, "italic", 1],
  [/~~([^~\n]+)~~$/, "strike", 2],
];

/** The marks a browser asks for by itself, from its own menus and keys. */
const FORMATS: Record<string, Mark | undefined> = { formatBold: "bold", formatItalic: "italic", formatUnderline: "underline", formatStrikeThrough: "strike" };
/** The ways a browser puts text in: inside one block they are its own to do. */
const TEXT = new Set(["insertText", "insertReplacementText", "insertCompositionText", "insertFromComposition", "insertFromYank", "insertTranspose"]);

type Step = { before: Block[]; after: Block[]; was?: Sel; now?: Sel; group?: string; at: number };

export interface EditorOptions {
  /** An id for a new block. */
  id(): string;
  /** The person changed the page: what changed. */
  onChange(edit: Edit): void;
  /** What is selected, or the "/" being typed after, changed. */
  onSelect(): void;
  /** A key, before the editor acts on it. True: it is taken. */
  onKey(e: KeyboardEvent): boolean;
  /** The caret left the first block upward. */
  onTop(): void;
  /** A link was pressed to be opened. */
  onOpen(href: string): void;
  /** ⌘K: a link is asked for. */
  onLink(): void;
}

export class Editor {
  blocks: Block[] = [START];
  slash: Slash | undefined;
  /** The blocks picked whole, in the page's order: by a band dragged over them (main.tsx), or ⌘A while some are. */
  picks: string[] = [];
  readonly #root: HTMLElement;
  readonly #opts: EditorOptions;
  readonly #els = new Map<string, HTMLElement>();
  /** The block each element shows: what was drawn in it, or read back from it. */
  readonly #shown = new WeakMap<HTMLElement, Block>();
  /** The one block shown is START, which the file doesn't have yet. */
  #phantom = true;
  #editable = true;
  /** An input method is in the middle of a word: the browser's own text is left alone until it ends. */
  #composing = false;
  /** The file's blocks that came while composing. */
  #waiting: Block[] | undefined;
  /** The marks the next letter typed at a place takes, set with nothing selected. */
  #pending: { pos: Pos; marks: number } | undefined;
  /** The selection as it last was in the page, for a control that took the focus. */
  #last: Sel | undefined;
  #picked: HTMLElement | undefined;
  #undo: Step[] = [];
  #redo: Step[] = [];
  readonly #off = new AbortController();

  constructor(root: HTMLElement, opts: EditorOptions) {
    this.#root = root;
    this.#opts = opts;
    const on = { signal: this.#off.signal };
    root.addEventListener("beforeinput", (e) => this.#before(e), on);
    root.addEventListener("input", (e) => this.#read(e as InputEvent), on);
    root.addEventListener("keydown", (e) => this.#key(e), on);
    root.addEventListener("compositionstart", () => this.#compose(), on);
    root.addEventListener("compositionend", () => this.#composed(), on);
    root.addEventListener("paste", (e) => this.#paste(e), on);
    root.addEventListener("copy", (e) => this.#copy(e, false), on);
    root.addEventListener("cut", (e) => this.#copy(e, true), on);
    root.addEventListener("mousedown", (e) => this.#press(e), on);
    root.addEventListener("click", (e) => this.#click(e), on);
    root.addEventListener("dblclick", () => this.#twice(), on);
    // Text dragged within the page would be moved by the browser, across blocks.
    root.addEventListener("dragstart", (e) => e.preventDefault(), on);
    document.addEventListener("selectionchange", () => this.#selected(), on);
    this.#render();
  }

  destroy() {
    this.#off.abort();
  }

  /** Whether the page can be changed here. A viewer's can't. */
  editable(can: boolean) {
    this.#editable = can;
    this.#root.contentEditable = String(can);
  }

  /** The file's blocks as they are now. What this person has selected stays where it is in the words. */
  set(blocks: Block[], force = false) {
    if (this.#composing && !force) return void (this.#waiting = blocks);
    this.#waiting = undefined;
    const phantom = !blocks.length;
    if (phantom && this.#phantom && !force) return;
    const next = phantom ? [START] : blocks;
    if (!force && next.length === this.blocks.length && next.every((b, i) => same(b, this.blocks[i]))) return;
    const sel = document.activeElement === this.#root ? this.sel() : undefined;
    const carried = sel && { anchor: this.#carry(sel.anchor, next), focus: this.#carry(sel.focus, next) };
    this.blocks = next;
    this.#phantom = phantom;
    this.#render(force);
    if (carried) this.#select(carried, false);
    this.#slashed();
    this.#opts.onSelect();
  }

  /** A place after the file changed the page: the same block, moved by what changed before it in its text. */
  #carry(pos: Pos, next: Block[]): Pos {
    const was = this.#block(pos.id);
    const now = next.find((b) => b.id === pos.id);
    if (!was || !now) {
      const near = next[Math.min(this.blocks.findIndex((b) => b.id === pos.id), next.length - 1)] ?? next[0]!;
      return { id: near.id, at: 0 };
    }
    if (was.text === now.text) return pos;
    const d = stretch(plain(runsOf(was)), plain(runsOf(now)));
    return { id: pos.id, at: pos.at <= d.from ? pos.at : pos.at >= d.to ? pos.at + d.toB - d.to : d.toB };
  }

  #block(id: string): Block | undefined {
    return this.blocks.find((b) => b.id === id);
  }
  #index(id: string): number {
    return this.blocks.findIndex((b) => b.id === id);
  }
  /** A block's element. */
  el(id: string): HTMLElement | undefined {
    return this.#els.get(id);
  }

  // Drawing

  /** The root's children made the blocks' elements, in order, each showing its block. `all`: every one is drawn again. */
  #render(all = false) {
    const root = this.#root;
    const live = new Set(this.blocks.map((b) => b.id));
    for (const [id, el] of this.#els) {
      if (live.has(id)) continue;
      el.remove();
      this.#els.delete(id);
    }
    let at = root.firstChild;
    /** The number the next numbered row gets, for each depth. */
    const counts: number[] = [];
    for (const b of this.blocks) {
      let el = this.#els.get(b.id);
      if (!el) {
        el = document.createElement("div");
        el.className = "blk";
        el.dataset.id = b.id;
        this.#els.set(b.id, el);
      }
      if (el === at) at = at.nextSibling;
      else root.insertBefore(el, at);
      const was = all ? undefined : this.#shown.get(el);
      if (was?.kind !== b.kind) {
        el.dataset.kind = b.kind;
        if (b.kind === "divider") el.contentEditable = "false";
        else el.removeAttribute("contenteditable");
      }
      if (!was || was.kind !== b.kind || was.text !== b.text) el.replaceChildren(b.kind === "divider" ? document.createElement("hr") : toNodes(runsOf(b)));
      this.#shown.set(el, b);
      const depth = b.indent ?? 0;
      if (b.kind === "number") {
        counts[depth] = (counts[depth] ?? 0) + 1;
        counts.length = depth + 1;
      } else counts.length = LISTS.includes(b.kind) ? Math.min(counts.length, depth) : 0;
      const data = { indent: depth || undefined, checked: b.checked ? "" : undefined, empty: b.kind !== "divider" && !b.text ? "" : undefined, n: b.kind === "number" ? String(counts[depth]) : undefined };
      for (const [name, value] of Object.entries(data)) {
        if (value === undefined) delete el.dataset[name];
        else if (el.dataset[name] !== String(value)) el.dataset[name] = String(value);
      }
    }
    // What the browser left that is no block.
    while (at) {
      const next = at.nextSibling;
      at.remove();
      at = next;
    }
    if (this.picks.some((id) => !live.has(id))) this.picks = this.picks.filter((id) => live.has(id));
  }

  // Whole blocks

  /**
   * Picks these blocks whole, and lets go of the rest. While any is picked the caret is hidden and nothing is typed:
   * the keys are about the blocks (#pickedKey), and a press in the text or beside it lets go of them.
   */
  choose(ids: string[]) {
    const next = this.#editable ? this.blocks.filter((b) => ids.includes(b.id)).map((b) => b.id) : [];
    if (next.length === this.picks.length && next.every((id, i) => id === this.picks[i])) return;
    for (const id of this.picks) this.#els.get(id)?.classList.toggle("is-chosen", next.includes(id));
    for (const id of next) this.#els.get(id)?.classList.add("is-chosen");
    this.picks = next;
    this.#root.classList.toggle("is-picking", next.length > 0);
    if (next.length) {
      // The keys come here. The browser may put a caret back with the focus: the styles hide it (.is-picking).
      this.#root.focus({ preventScroll: true });
      getSelection()?.removeAllRanges();
    }
    this.#opts.onSelect();
  }

  /** A key while blocks are picked. True: it was about them. */
  #pickedKey(e: KeyboardEvent): boolean {
    const ids = this.picks;
    if (e.key === "Escape") return this.choose([]), true;
    if (e.key === "Backspace" || e.key === "Delete") {
      const i = this.#index(ids[0]!);
      const rest = this.blocks.filter((b) => !ids.includes(b.id));
      const near = rest[Math.max(i - 1, 0)];
      this.choose([]);
      this.#commit(rest, near && caret(near.id, i ? len(near) : 0));
      return true;
    }
    if (e.key === "Enter" || e.key === "ArrowUp" || e.key === "ArrowDown") {
      const up = e.key === "ArrowUp";
      const b = this.#block(up ? ids[0]! : ids.at(-1)!)!;
      this.choose([]);
      this.#select(caret(b.id, up ? 0 : len(b)));
      return true;
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "a") return this.choose(this.blocks.map((b) => b.id)), true;
    return false;
  }

  // The selection

  #pos(node: Node, offset: number): Pos | undefined {
    if (node === this.#root) {
      const child = this.#root.childNodes[offset];
      const last = this.blocks.at(-1)!;
      return child instanceof HTMLElement && child.dataset.id ? { id: child.dataset.id, at: 0 } : { id: last.id, at: len(last) };
    }
    const el = (node instanceof HTMLElement ? node : node.parentElement)?.closest<HTMLElement>(".blk");
    const b = el?.dataset.id ? this.#block(el.dataset.id) : undefined;
    if (!el || !b || !this.#root.contains(el)) return undefined;
    return { id: b.id, at: b.kind === "divider" ? 0 : Math.min(offsetOf(el, node, offset), len(b)) };
  }

  /** What is selected in the page, if the selection is in it. */
  sel(): Sel | undefined {
    const s = getSelection();
    if (!s?.anchorNode || !s.focusNode || !this.#root.contains(s.anchorNode) || !this.#root.contains(s.focusNode)) return undefined;
    const anchor = this.#pos(s.anchorNode, s.anchorOffset);
    const focus = this.#pos(s.focusNode, s.focusOffset);
    return anchor && focus ? { anchor, focus } : undefined;
  }

  /** The selection, or what it was before a control took the focus. */
  #sel(): Sel | undefined {
    const sel = this.sel() ?? this.#last;
    return sel && this.#block(sel.anchor.id) && this.#block(sel.focus.id) ? sel : undefined;
  }

  /**
   * A selection in the page's order. One that ends at the start of a later block ends at the end of the block before:
   * a triple click selects that far, and means the one block.
   */
  #range(sel: Sel): { from: Pos; to: Pos; collapsed: boolean } {
    const i = this.#index(sel.anchor.id);
    const j = this.#index(sel.focus.id);
    let [from, to] = i > j || (i === j && sel.anchor.at > sel.focus.at) ? [sel.focus, sel.anchor] : [sel.anchor, sel.focus];
    // But for the page's last line when it is empty, which is where Select All ends.
    const ends = this.#index(to.id);
    if (from.id !== to.id && to.at === 0 && (ends < this.blocks.length - 1 || len(this.blocks[ends]!))) {
      const before = this.blocks[ends - 1]!;
      to = { id: before.id, at: len(before) };
    }
    return { from, to, collapsed: samePos(from, to) };
  }

  /** Each block a range touches, with the part of its text that is in it. */
  #parts({ from, to }: { from: Pos; to: Pos }): { b: Block; from: number; to: number }[] {
    const i = this.#index(from.id);
    const j = this.#index(to.id);
    return this.blocks.slice(i, j + 1).map((b, k) => ({ b, from: k ? 0 : from.at, to: i + k === j ? to.at : len(b) }));
  }

  #point(pos: Pos): [Node, number] | undefined {
    const el = this.#els.get(pos.id);
    const b = this.#block(pos.id);
    if (!el || !b) return undefined;
    return b.kind === "divider" ? [this.#root, [...this.#root.childNodes].indexOf(el)] : pointAt(el, Math.min(pos.at, len(b)));
  }

  #select(sel: Sel, reveal = true) {
    const a = this.#point(sel.anchor);
    const f = this.#point(sel.focus);
    if (!a || !f) return;
    if (document.activeElement !== this.#root) this.#root.focus({ preventScroll: true });
    getSelection()!.setBaseAndExtent(a[0], a[1], f[0], f[1]);
    this.#last = sel;
    if (reveal) this.#els.get(sel.focus.id)?.scrollIntoView({ block: "nearest" });
  }

  /** The selection changed, here or anywhere. */
  #selected() {
    const sel = this.sel();
    if (sel) this.#last = sel;
    if (this.#pending && !(sel && samePos(sel.anchor, sel.focus) && samePos(sel.focus, this.#pending.pos))) this.#pending = undefined;
    // A divider holds no caret: it is outlined while the selection is on it.
    const on = sel && samePos(sel.anchor, sel.focus) && this.#block(sel.focus.id)?.kind === "divider" ? this.#els.get(sel.focus.id) : undefined;
    if (on !== this.#picked) {
      this.#picked?.classList.remove("is-picked");
      on?.classList.add("is-picked");
      this.#picked = on;
    }
    this.#slashed();
    this.#opts.onSelect();
  }

  /** The word a place is in or beside, else the nearest one before it: what a double click past a line's end takes. */
  #word(pos: Pos): Sel | undefined {
    const b = this.#block(pos.id);
    let found: RegExpExecArray | undefined;
    for (const word of b ? plain(runsOf(b)).matchAll(/[\p{L}\p{N}_'’-]+/gu) : []) {
      if (word.index > pos.at && found) break;
      found = word;
      if (word.index + word[0].length >= pos.at) break;
    }
    return found && { anchor: { id: pos.id, at: found.index }, focus: { id: pos.id, at: found.index + found[0].length } };
  }

  /** A double click the browser answered with a caret alone, beside a word. */
  #twice() {
    const sel = this.sel();
    const word = sel && samePos(sel.anchor, sel.focus) ? this.#word(sel.focus) : undefined;
    if (word) this.#select(word, false);
  }

  /**
   * A press beside the column, at a point of the window: the caret goes to the text nearest to it. A second press
   * takes the word there, a third the block.
   */
  press(x: number, y: number, count: number) {
    this.choose([]);
    const box = this.#root.getBoundingClientRect();
    const [px, py] = [Math.min(Math.max(x, box.left + 1), box.right - 1), Math.min(Math.max(y, box.top + 1), box.bottom - 1)];
    const at = document.caretPositionFromPoint?.(px, py);
    const range = at ? undefined : document.caretRangeFromPoint?.(px, py);
    const node = at?.offsetNode ?? range?.startContainer;
    const pos = node && this.#root.contains(node) ? this.#pos(node, at?.offset ?? range!.startOffset) : undefined;
    if (!pos) return;
    const all: Sel = { anchor: { id: pos.id, at: 0 }, focus: { id: pos.id, at: len(this.#block(pos.id)!) } };
    this.#select(count >= 3 ? all : ((count === 2 && this.#word(pos)) || caret(pos.id, pos.at)), false);
  }

  /** Where the selection is on the screen: its box, or the caret's. */
  rect(): DOMRect | undefined {
    const s = getSelection();
    if (!s?.rangeCount || !this.sel()) return undefined;
    const range = s.getRangeAt(0);
    const box = range.getBoundingClientRect();
    if (box.width || box.height) return box;
    // A caret has no box in an empty line: the line's own, then.
    const [first] = range.getClientRects();
    const el = this.#els.get(this.sel()!.focus.id);
    const line = el?.getBoundingClientRect();
    return first ?? (line && new DOMRect(line.left + parseFloat(getComputedStyle(el!).paddingLeft), line.top, 0, Math.min(line.height, 28)));
  }

  /** What the selection is made of, for the controls. */
  chosen(): Chosen | undefined {
    const sel = this.#sel();
    if (!sel) return undefined;
    const range = this.#range(sel);
    const parts = this.#parts(range);
    const ids = parts.map((p) => p.b.id);
    const kind = parts.every((p) => p.b.kind === parts[0]!.b.kind) ? parts[0]!.b.kind : undefined;
    if (range.collapsed) {
      const b = parts[0]!.b;
      const marks = this.#pending && samePos(this.#pending.pos, range.from) ? this.#pending.marks : styleAt(runsOf(b), range.from.at).marks;
      return { collapsed: true, marks: b.kind === "code" ? 0 : marks, href: linkAt(runsOf(b), range.from.at)?.href, kind, ids };
    }
    const runs = parts.flatMap((p) => (p.b.kind === "code" ? [] : slice(runsOf(p.b), p.from, p.to)));
    const href = runs[0]?.href;
    return { collapsed: false, marks: runs.length ? runs.reduce((all, run) => all & run.marks, ~0) : 0, href: runs.every((run) => run.href === href) ? href : undefined, kind, ids };
  }

  // Changes

  /** The blocks as the person just made them: drawn, remembered for Undo, and handed on as what changed. */
  #commit(next: Block[], sel?: Sel, group?: string, history = true, place = true) {
    const prev = this.blocks;
    if (!next.length) {
      next = [made(this.#opts.id(), "text", [])];
      sel = caret(next[0]!.id, 0);
    }
    if (next.length === prev.length && next.every((b, i) => same(b, prev[i]))) return void (sel && place && this.#select(sel));
    if (history) {
      const last = this.#undo.at(-1);
      const now = Date.now();
      if (group && last?.group === group && now - last.at < 1000) Object.assign(last, { after: next, now: sel, at: now });
      else this.#undo.push({ before: prev, after: next, was: this.#last, now: sel, group, at: now });
      if (this.#undo.length > 200) this.#undo.shift();
      this.#redo = [];
    }
    this.blocks = next;
    this.#render();
    // Where the browser typed, the caret is where it put it.
    if (sel && place && !this.#composing) this.#select(sel);
    else if (sel) this.#last = sel;
    const edit = diff(this.#phantom ? [] : prev, next);
    this.#phantom = false;
    this.#slashed();
    if (Object.keys(edit).length) this.#opts.onChange(edit);
    this.#opts.onSelect();
  }

  get canUndo() {
    return this.#undo.length > 0;
  }
  get canRedo() {
    return this.#redo.length > 0;
  }

  /** Takes back this person's last change, or with `again` makes it once more: only the blocks it touched, as they were. */
  undo(again = false) {
    const step = (again ? this.#redo : this.#undo).pop();
    if (!step) return;
    (again ? this.#undo : this.#redo).push(step);
    const next = edited(this.blocks, again ? diff(step.before, step.after) : diff(step.after, step.before));
    const sel = again ? step.now : step.was;
    this.#commit(next, sel && next.some((b) => b.id === sel.anchor.id) && next.some((b) => b.id === sel.focus.id) ? sel : undefined, undefined, false);
  }

  /** The blocks without what is selected, and where the caret is then. */
  #cleared(): { blocks: Block[]; at: Pos } | undefined {
    const sel = this.#sel();
    if (!sel) return undefined;
    const range = this.#range(sel);
    return range.collapsed ? { blocks: [...this.blocks], at: range.from } : cut(this.blocks, range.from, range.to);
  }

  /** Text put where the caret is, in place of what is selected. */
  #type(text: string, style?: { marks: number; href?: string }) {
    const cleared = this.#cleared();
    if (!cleared) return;
    const { blocks, at } = cleared;
    const i = blocks.findIndex((b) => b.id === at.id);
    const b = blocks[i]!;
    if (b.kind === "divider") {
      const after = made(this.#opts.id(), "text", [{ text, marks: 0, ...style }]);
      blocks.splice(i + 1, 0, after);
      return this.#commit(blocks, caret(after.id, text.length));
    }
    const runs = runsOf(b);
    const taken = b.kind === "code" ? { marks: 0 } : (style ?? (this.#pending && samePos(this.#pending.pos, at) ? { marks: this.#pending.marks } : styleAt(runs, at.at)));
    blocks[i] = withRuns(b, [...slice(runs, 0, at.at), { text, ...taken }, ...slice(runs, at.at)]);
    this.#pending = undefined;
    this.#commit(blocks, caret(b.id, at.at + text.length), `type:${b.id}`);
  }

  /** Enter: the block in two at the caret. An empty row of a list steps out of it, and so does a code's empty last line. */
  #enter() {
    const cleared = this.#cleared();
    if (!cleared) return;
    const { blocks, at } = cleared;
    const i = blocks.findIndex((b) => b.id === at.id);
    const b = blocks[i]!;
    const runs = runsOf(b);
    const n = length(runs);
    const id = this.#opts.id();
    if (b.kind === "divider" || (b.kind === "code" && at.at === n && b.text.endsWith("\n"))) {
      if (b.kind === "code") blocks[i] = { ...b, text: b.text.slice(0, -1) };
      blocks.splice(i + 1, 0, made(id, "text", []));
      return this.#commit(blocks, caret(id, 0));
    }
    if (b.kind === "code") return this.#type("\n");
    if (!n && b.kind !== "text") {
      blocks[i] = b.indent ? made(b.id, b.kind, [], { ...b, indent: b.indent - 1 }) : made(b.id, "text", []);
      return this.#commit(blocks, caret(b.id, 0));
    }
    const kind = HEADINGS.includes(b.kind) ? "text" : b.kind;
    // At a block's start the new one is above it, and the block keeps what it is.
    if (!at.at && n) {
      blocks.splice(i, 0, made(id, kind, [], { indent: b.indent }));
      return this.#commit(blocks, caret(b.id, 0));
    }
    blocks[i] = withRuns(b, slice(runs, 0, at.at));
    blocks.splice(i + 1, 0, made(id, kind, slice(runs, at.at), { indent: b.indent }));
    this.#commit(blocks, caret(id, 0));
  }

  /** Backspace at a block's start, or Delete at its end (`forward`): it steps out of what it is, or joins its neighbour. */
  #join(at: Pos, forward: boolean) {
    const blocks = [...this.blocks];
    const i = blocks.findIndex((b) => b.id === at.id);
    const b = blocks[i]!;
    if (b.kind === "divider") {
      blocks.splice(i, 1);
      const near = blocks[i - 1] ?? blocks[i];
      return this.#commit(blocks, near && caret(near.id, blocks[i - 1] ? len(near) : 0));
    }
    if (!forward && b.kind !== "text") {
      blocks[i] = b.indent ? made(b.id, b.kind, runsOf(b), { ...b, indent: b.indent - 1 }) : retype(b, "text");
      return this.#commit(blocks, caret(b.id, 0));
    }
    if (!forward && !i) return this.#opts.onTop();
    const [a, z] = forward ? [b, blocks[i + 1]] : [blocks[i - 1]!, b];
    if (!z) return;
    const j = blocks.indexOf(a);
    // A divider beside it goes; an empty line gives way to what it meets.
    if (a.kind === "divider" || z.kind === "divider" || (forward && !len(a))) {
      const gone = a.kind === "divider" || (z.kind !== "divider" && forward) ? a : z;
      blocks.splice(blocks.indexOf(gone), 1);
      const stays = gone === a ? z : a;
      return this.#commit(blocks, caret(stays.id, stays === a ? len(a) : 0));
    }
    blocks.splice(j, 2, withRuns(a, [...runsOf(a), ...(a.kind === "code" ? bare(runsOf(z)) : runsOf(z))]));
    this.#commit(blocks, caret(a.id, len(a)));
  }

  /** Puts a mark on what is selected, or takes it off if all of it has it. With nothing selected, it is for what is typed next. */
  mark(mark: Mark) {
    const sel = this.#sel();
    if (!sel || !this.#editable) return;
    const range = this.#range(sel);
    const bit = BIT[mark];
    const parts = this.#parts(range).filter((p) => p.b.kind !== "code" && p.b.kind !== "divider");
    if (!parts.length) return;
    if (range.collapsed) {
      const now = this.#pending && samePos(this.#pending.pos, range.from) ? this.#pending.marks : styleAt(runsOf(parts[0]!.b), range.from.at).marks;
      this.#select(sel, false);
      this.#pending = { pos: range.from, marks: now ^ bit };
      return this.#opts.onSelect();
    }
    const all = parts.every((p) => slice(runsOf(p.b), p.from, p.to).every((run) => run.marks & bit));
    this.#restyle(sel, parts, (run) => ({ ...run, marks: all ? run.marks & ~bit : run.marks | bit }));
  }

  #restyle(sel: Sel, parts: { b: Block; from: number; to: number }[], change: (run: Run) => Run) {
    const next = this.blocks.map((b) => {
      const part = parts.find((p) => p.b === b);
      return part ? withRuns(b, restyle(runsOf(b), part.from, part.to, change)) : b;
    });
    this.#commit(next, sel);
  }

  /** Makes what is selected a link to `href`, or with none takes its link off. With nothing selected, it is the link the caret is in. */
  link(href: string | undefined) {
    const sel = this.#sel();
    if (!sel || !this.#editable) return;
    const range = this.#range(sel);
    let parts = this.#parts(range).filter((p) => p.b.kind !== "code" && p.b.kind !== "divider");
    if (range.collapsed) {
      const around = parts[0] && linkAt(runsOf(parts[0].b), range.from.at);
      if (!around) return;
      parts = [{ b: parts[0]!.b, from: around.from, to: around.to }];
    }
    this.#restyle(sel, parts, ({ text, marks }) => ({ text, marks, ...(href && { href }) }));
  }

  /** Makes the blocks (those selected, unless named) a kind. `toggle`: back to text if they all are that already. */
  turn(kind: Kind, ids = this.chosen()?.ids ?? [], toggle = false) {
    if (!this.#editable || !ids.length || kind === "divider") return;
    const to = toggle && ids.every((id) => this.#block(id)?.kind === kind) ? "text" : kind;
    const sel = this.#sel();
    this.#commit(this.blocks.map((b) => (ids.includes(b.id) ? retype(b, to) : b)), sel);
  }

  /** Sets the selected rows of a list one step in, or out. */
  #indent(by: number): boolean {
    const sel = this.#sel();
    const rows = sel ? this.#parts(this.#range(sel)).filter((p) => LISTS.includes(p.b.kind)) : [];
    if (!sel || !rows.length) return false;
    const next = this.blocks.map((b) => (rows.some((p) => p.b === b) ? made(b.id, b.kind, runsOf(b), { ...b, indent: Math.max(0, (b.indent ?? 0) + by) }) : b));
    if (next.some((b, i) => !same(b, this.blocks[i]))) this.#commit(next, sel);
    return true;
  }

  /** Ticks a to-do, or unticks it. */
  check(id: string) {
    const b = this.#block(id);
    if (!b || b.kind !== "todo" || !this.#editable) return;
    this.#commit(this.blocks.map((one) => (one === b ? made(b.id, "todo", runsOf(b), { ...b, checked: !b.checked }) : one)));
  }

  /** Moves a block to after another, or with null to the top. */
  move(id: string, after: string | null) {
    const b = this.#block(id);
    if (!b || id === after || !this.#editable) return;
    const rest = this.blocks.filter((one) => one !== b);
    rest.splice(after === null ? 0 : rest.findIndex((one) => one.id === after) + 1, 0, b);
    if (rest.some((one, i) => one !== this.blocks[i])) this.#commit(rest);
  }

  remove(id: string) {
    if (this.#block(id) && this.#editable) this.#commit(this.blocks.filter((b) => b.id !== id));
  }

  duplicate(id: string) {
    const i = this.#index(id);
    if (i < 0 || !this.#editable) return;
    const copy = { ...this.blocks[i]!, id: this.#opts.id() };
    this.#commit([...this.blocks.slice(0, i + 1), copy, ...this.blocks.slice(i + 1)], caret(copy.id, len(copy)));
  }

  /** The caret at the page's start, or its end. At the end, a page that ends in a divider or code gets a line to type on. */
  focus(end = false) {
    const last = this.blocks.at(-1)!;
    if (!end) return this.#select(caret(this.blocks[0]!.id, 0));
    if (!this.#editable || (last.kind !== "divider" && last.kind !== "code")) return this.#select(caret(last.id, len(last)));
    const line = made(this.#opts.id(), "text", []);
    this.#commit([...this.blocks, line], caret(line.id, 0));
  }

  /** A new empty line at the top, with the caret in it: Enter in the title. */
  open() {
    const first = this.blocks[0]!;
    if (first.kind === "text" && !first.text) return this.focus();
    const line = made(this.#opts.id(), "text", []);
    this.#commit([line, ...this.blocks], caret(line.id, 0));
  }

  // The "/" menu

  /** Keeps `slash` in step with the caret: it lasts while the caret is after its "/", on the same line. */
  #slashed() {
    const s = this.slash;
    if (!s) return;
    const sel = this.sel();
    const b = this.#block(s.id);
    const text = b && plain(runsOf(b));
    const at = sel && samePos(sel.anchor, sel.focus) && sel.focus.id === s.id ? sel.focus.at : -1;
    const query = text?.slice(s.from + 1, Math.max(at, 0)) ?? "";
    if (at <= s.from || text![s.from] !== "/" || query.includes("\n") || query.length > 24) this.slash = undefined;
    else s.query = query;
  }

  /** Ends the "/" menu, leaving what was typed. */
  dismiss() {
    this.slash = undefined;
    this.#opts.onSelect();
  }

  /** The "/" and what was typed after it become a block of `kind`: this one if it holds nothing else, else a new one under it. */
  pick(kind: Kind) {
    const s = this.slash;
    const i = s ? this.#index(s.id) : -1;
    if (!s || i < 0) return;
    this.slash = undefined;
    const blocks = [...this.blocks];
    const b = blocks[i]!;
    const runs = runsOf(b);
    const rest = [...slice(runs, 0, s.from), ...slice(runs, s.from + 1 + s.query.length)];
    const id = this.#opts.id();
    if (kind === "divider") {
      // A line to go on typing under it.
      const line = made(this.#opts.id(), "text", []);
      blocks.splice(i, 1, ...(length(rest) ? [withRuns(b, rest)] : []), made(id, "divider", []), line);
      return this.#commit(blocks, caret(line.id, 0));
    }
    if (!length(rest)) {
      blocks[i] = made(b.id, kind, [], b);
      return this.#commit(blocks, caret(b.id, 0));
    }
    blocks[i] = withRuns(b, rest);
    blocks.splice(i + 1, 0, made(id, kind, [], LISTS.includes(b.kind) ? b : {}));
    this.#commit(blocks, caret(id, 0));
  }

  // What the browser tells

  #before(e: InputEvent) {
    const type = e.inputType;
    if (type === "historyUndo" || type === "historyRedo") {
      e.preventDefault();
      return this.undo(type === "historyRedo");
    }
    const format = FORMATS[type];
    if (format) {
      e.preventDefault();
      return this.mark(format);
    }
    // The browser's own text is its to change while a word is being composed.
    if (this.#composing || e.isComposing) return;
    const sel = this.sel();
    if (!sel || this.picks.length) return e.preventDefault();
    const range = this.#range(sel);
    const b = this.#block(range.from.id)!;
    const one = range.from.id === range.to.id && b.kind !== "divider";
    if (type === "insertParagraph") {
      e.preventDefault();
      return this.#enter();
    }
    if (type === "insertLineBreak") {
      e.preventDefault();
      return b.kind === "divider" ? this.#enter() : this.#type("\n");
    }
    if (type.startsWith("delete")) {
      if (!range.collapsed) {
        // Inside one block the browser deletes well enough.
        if (one) return;
        e.preventDefault();
        const { blocks, at } = cut(this.blocks, range.from, range.to);
        return this.#commit(blocks, caret(at.id, at.at));
      }
      const forward = type.endsWith("Forward");
      if (b.kind !== "divider" && (forward ? range.from.at < len(b) : range.from.at > 0)) return;
      e.preventDefault();
      return this.#join(range.from, forward);
    }
    // A paste comes as its own event; a list or a rule of the browser's own making is not one of the page's.
    if (!TEXT.has(type)) return e.preventDefault();
    const text = e.data ?? e.dataTransfer?.getData("text/plain") ?? "";
    // One block's text, with no marks waiting, is the browser's to type in.
    if (one && !text.includes("\n") && !(this.#pending && range.collapsed && type === "insertText")) return;
    e.preventDefault();
    if (text) this.#type(text.replace(/\r\n?/g, "\n"));
  }

  /** After the browser changed a block's text: the block read back from its element, and what its new text sets off. */
  #read(e?: InputEvent) {
    const place = getSelection();
    const node = place?.focusNode;
    const el = (node instanceof HTMLElement ? node : node?.parentElement)?.closest<HTMLElement>(".blk");
    const b = el?.dataset.id ? this.#block(el.dataset.id) : undefined;
    if (!place || !node || !el || !b || b.kind === "divider") return this.#composing ? undefined : this.#render();
    const read = fromNodes(el);
    let next = withRuns(b, b.kind === "code" ? bare(read) : read);
    if (same(next, b)) return;
    this.#shown.set(el, next);
    // The caret is where the browser left it, in the text as it is now.
    const at = Math.min(offsetOf(el, node, place.focusOffset), length(read));
    const sel = caret(b.id, at);
    const blocks = this.blocks.map((one) => (one === b ? next : one));
    const typed = !this.#composing && e?.inputType === "insertText" ? e.data : undefined;
    const text = plain(runsOf(next));
    if (typed === "/" && next.kind !== "code" && (at < 2 || /\s/.test(text[at - 2]!))) this.slash = { id: b.id, from: at - 1, query: "" };
    if (typed === " " && next.kind === "text") {
      const start = STARTS.find(([re]) => re.test(text.slice(0, at - 1)));
      if (start) {
        next = made(b.id, start[1], slice(runsOf(next), at), { checked: start[2] });
        return this.#commit(blocks.map((one) => (one.id === b.id ? next : one)), caret(b.id, 0));
      }
    }
    if (typed === "-" && next.kind === "text" && text === "---") {
      const line = made(this.#opts.id(), "text", []);
      const i = this.#index(b.id);
      return this.#commit([...blocks.slice(0, i), made(b.id, "divider", []), line, ...blocks.slice(i + 1)], caret(line.id, 0));
    }
    if (typed && "`*~".includes(typed) && next.kind !== "code") {
      for (const [re, mark, n] of WRAPS) {
        const found = re.exec(text.slice(0, at));
        if (!found || found[1]!.trim() !== found[1]) continue;
        const from = at - found[0].length;
        const runs = runsOf(next);
        const outside = styleAt(runs, from).marks;
        const marked = slice(runs, from + n, at - n).map((run) => ({ ...run, marks: run.marks | BIT[mark] }));
        next = withRuns(b, [...slice(runs, 0, from), ...marked, ...slice(runs, at)]);
        this.#commit(blocks.map((one) => (one.id === b.id ? next : one)), caret(b.id, at - 2 * n));
        // What is typed next is outside the mark.
        this.#pending = { pos: { id: b.id, at: at - 2 * n }, marks: outside };
        return;
      }
    }
    this.#commit(blocks, sel, `type:${b.id}`, true, false);
  }

  #compose() {
    const sel = this.sel();
    const range = sel && this.#range(sel);
    // The browser would take a selection across blocks away itself, and their elements with it.
    if (range && range.from.id !== range.to.id) {
      const { blocks, at } = cut(this.blocks, range.from, range.to);
      this.#commit(blocks, caret(at.id, at.at));
    }
    this.#composing = true;
  }

  #composed() {
    this.#composing = false;
    this.#read();
    if (this.#waiting) this.set(this.#waiting);
  }

  #key(e: KeyboardEvent) {
    if (e.isComposing || this.#composing) return;
    if (this.#opts.onKey(e)) return e.preventDefault();
    if (!this.#editable) return;
    if (this.picks.length && this.#pickedKey(e)) return e.preventDefault();
    const mod = e.metaKey || e.ctrlKey;
    const key = e.key.toLowerCase();
    const take = (act: () => unknown) => {
      e.preventDefault();
      act();
    };
    if (mod && e.altKey && /^Digit[0-3]$/.test(e.code)) return take(() => this.turn((["text", "h1", "h2", "h3"] as const)[Number(e.code.slice(5))]!));
    if (mod && e.shiftKey && /^Digit[789]$/.test(e.code)) return take(() => this.turn(({ 7: "number", 8: "bullet", 9: "todo" } as const)[e.code.slice(5) as "7"]!, undefined, true));
    if (mod && !e.altKey) {
      if (key === "z") return take(() => this.undo(e.shiftKey));
      if (key === "y" && !e.shiftKey) return take(() => this.undo(true));
      if (key === "b" && !e.shiftKey) return take(() => this.mark("bold"));
      if (key === "i" && !e.shiftKey) return take(() => this.mark("italic"));
      if (key === "u" && !e.shiftKey) return take(() => this.mark("underline"));
      if (key === "e" && !e.shiftKey) return take(() => this.mark("code"));
      if (key === "x" && e.shiftKey) return take(() => this.mark("strike"));
      if (key === "k" && !e.shiftKey) return take(() => this.#opts.onLink());
      if (key === "enter") {
        const ids = this.chosen()?.ids.filter((id) => this.#block(id)?.kind === "todo") ?? [];
        if (ids[0]) return take(() => this.check(ids[0]!));
      }
      return;
    }
    const sel = this.sel();
    if (!sel) return;
    const b = this.#block(sel.focus.id)!;
    if (key === "tab") {
      if (b.kind === "code") return take(() => this.#type("  "));
      // In a list it sets the row in. Anywhere else it is the keyboard's way out of the page.
      if (this.#indent(e.shiftKey ? -1 : 1)) e.preventDefault();
      return;
    }
    if (key === "arrowup" && !e.shiftKey && samePos(sel.anchor, sel.focus) && !this.#index(b.id)) {
      const line = this.rect();
      const top = this.#els.get(b.id)!.getBoundingClientRect().top;
      if (!line || line.top - top < line.height) take(() => this.#opts.onTop());
    }
  }

  #paste(e: ClipboardEvent) {
    e.preventDefault();
    const sel = this.sel();
    if (!sel || !e.clipboardData || !this.#editable) return;
    const text = e.clipboardData.getData("text/plain").replace(/\r\n?/g, "\n");
    const html = e.clipboardData.getData("text/html");
    const range = this.#range(sel);
    const b = this.#block(range.from.id)!;
    if (b.kind === "code" && range.from.id === range.to.id) return void (text && this.#type(text));
    // An address alone is a link: on what is selected, or as its own words.
    const href = /^https?:\/\/\S+$/.test(text.trim()) ? linkOf(text.trim()) : undefined;
    if (href && !range.collapsed) return this.link(href);
    if (href) return this.#type(text.trim(), { marks: 0, href });
    const pasted = html ? fromHtml(html) : fromText(text);
    if (pasted.length) this.#insert(pasted);
    else if (text) this.#type(text);
  }

  /** Blocks put where the caret is. One block of words goes into the line; more split it. */
  #insert(pasted: Loose[]) {
    const cleared = this.#cleared();
    if (!cleared) return;
    const { blocks, at } = cleared;
    const i = blocks.findIndex((b) => b.id === at.id);
    const b = blocks[i]!;
    const runs = runsOf(b);
    const head = slice(runs, 0, at.at);
    const tail = slice(runs, at.at);
    const words = (one: Loose) => runsOf({ ...one, id: "" });
    const [only] = pasted;
    if (b.kind === "code" || (pasted.length === 1 && only!.kind !== "divider" && only!.kind !== "code" && b.kind !== "divider")) {
      const into = b.kind === "code" ? bare(pasted.flatMap((one, k) => [...(k ? [{ text: "\n", marks: 0 }] : []), ...words(one)])) : words(only!);
      // An empty line takes what the pasted block is, too.
      const taken = b.kind === "text" && !runs.length ? { ...b, ...only, id: b.id } : b;
      blocks[i] = withRuns(taken, [...head, ...into, ...tail]);
      return this.#commit(blocks, caret(b.id, at.at + length(into)));
    }
    const fresh = pasted.map((one) => ({ ...one, id: this.#opts.id() }));
    const before = head.length || b.kind === "divider" ? [withRuns(b, head)] : [];
    const after = tail.length ? [made(before.length ? this.#opts.id() : b.id, b.kind, tail, b)] : [];
    blocks.splice(i, 1, ...before, ...fresh, ...after);
    const last = fresh.at(-1)!;
    this.#commit(blocks, caret(last.id, len(last)));
  }

  #copy(e: ClipboardEvent, cutting: boolean) {
    // Blocks picked whole are what is copied, whole.
    if (this.picks.length && e.clipboardData) {
      const ids = this.picks;
      const picked = this.blocks.filter((b) => ids.includes(b.id));
      e.preventDefault();
      e.clipboardData.setData("text/plain", toText(picked));
      e.clipboardData.setData("text/html", toHtml(picked));
      if (!cutting) return;
      this.choose([]);
      return this.#commit(this.blocks.filter((b) => !ids.includes(b.id)));
    }
    const sel = this.sel();
    const range = sel && this.#range(sel);
    if (!range || range.collapsed || !e.clipboardData) return;
    e.preventDefault();
    const parts = this.#parts(range);
    const picked: Loose[] = parts.map(({ b, from, to }) => withRuns(b, slice(runsOf(b), from, to)));
    e.clipboardData.setData("text/plain", parts.length === 1 ? plain(slice(runsOf(parts[0]!.b), parts[0]!.from, parts[0]!.to)) : toText(picked));
    e.clipboardData.setData("text/html", toHtml(picked));
    if (!cutting || !this.#editable) return;
    const { blocks, at } = cut(this.blocks, range.from, range.to);
    this.#commit(blocks, caret(at.id, at.at));
  }

  /** A press on a to-do's box ticks it, and one on a divider selects it. Neither moves the caret into them. */
  #press(e: MouseEvent) {
    this.choose([]);
    const el = (e.target as HTMLElement).closest<HTMLElement>(".blk");
    const b = el?.dataset.id ? this.#block(el.dataset.id) : undefined;
    if (!el || !b || e.button) return;
    if (b.kind === "divider") {
      e.preventDefault();
      if (this.#editable) this.#select(caret(b.id, 0), false);
    } else if (b.kind === "todo" && this.#editable) {
      const box = el.getBoundingClientRect();
      const start = box.left + parseFloat(getComputedStyle(el).paddingLeft);
      if (e.clientX >= start || e.clientX < start - 28) return;
      e.preventDefault();
      this.check(b.id);
    }
  }

  /** A link opens for a viewer's press, and with ⌘ for who can write, whose press puts the caret. */
  #click(e: MouseEvent) {
    const link = (e.target as HTMLElement).closest<HTMLElement>("a[data-href]");
    if (link && (!this.#editable || e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      this.#opts.onOpen(link.dataset.href!);
    }
  }
}
