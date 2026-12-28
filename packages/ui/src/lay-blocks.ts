// Two people's changes to a document of blocks (Pages, Docs), in one document: an edit made where a block was `from` is
// laid over the block as it is now. What each of them wrote stays. Where both changed the same words, both versions
// stand, one below the other: what becomes of those is decided here alone (layBlocks' `beside`). The file and every page
// on it run the same edits through this, so they come to the same document.
import { carried } from "./lay";
import { rebase, stretch } from "./rebase";

/** What a document says of its blocks. */
export interface Blocks<B extends { id: string }> {
  /** A block's words, which can be cut in two and joined to another's. Undefined for one that is no words (a table, a rule). */
  words(b: B): string | undefined;
  /** `b` with other words. */
  reworded(b: B, words: string): B;
  /** What a block says in `mine` and in `now`, each changed from `from`, as one block with both. Undefined where both changed the same. */
  both(from: B, mine: B, now: B): B | undefined;
  /** What a block says, as text: "" where it says nothing. */
  says(b: B): string;
  same(a: B, b: B): boolean;
  /** The most characters a block's words come to. */
  max: number;
}
export type BlocksEdit<B> = { put?: B[]; place?: { id: string; after: string | null }[]; remove?: string[]; from?: B[] };

/**
 * Where each line of a table's cells (its rows, or its columns) is once lines were put in or taken out in one place and
 * somebody typed in others: where the most cells still say the same. -1 for one that is gone.
 */
function moved(before: string[][], after: string[][]): (line: number) => number {
  const by = after.length - before.length;
  if (!by) return (i) => i;
  const alike = (a: string[], b: string[]) => {
    const rest = [...b];
    return a.filter((cell) => rest.includes(cell) && rest.splice(rest.indexOf(cell), 1)).length;
  };
  // Lines before `at` stay, ones after it (and after what was taken out there) move.
  const to = (at: number) => (i: number) => (i < at ? i : i < at - Math.min(by, 0) ? -1 : i + by);
  let best = { at: 0, score: -1 };
  for (let at = 0; at <= before.length + Math.min(by, 0); at++) {
    const score = before.reduce((sum, line, i) => (to(at)(i) < 0 ? sum : sum + alike(line, after[to(at)(i)]!)), 0);
    if (score >= best.score) best = { at, score };
  }
  return to(best.at);
}
const turned = (rows: string[][]) => (rows[0] ?? []).map((_, c) => rows.map((row) => row[c] ?? ""));
/** Where a table's cell is once somebody else made its rows `now`. Undefined where it is gone. */
export function movedCell(was: string[][], now: string[][], { r, c }: { r: number; c: number }): { r: number; c: number } | undefined {
  const to = { r: moved(was, now)(r), c: moved(turned(was), turned(now))(c) };
  return to.r < 0 || to.c < 0 ? undefined : to;
}

/** A table's cells, changed twice from `was`: cell by cell, also where one of the two put in or took out rows or columns. Undefined where both changed the same words, or both its shape. */
export function bothCells(was: string[][], a: string[][], b: string[][]): string[][] | undefined {
  const wide = (rows: string[][]) => rows[0]?.length ?? 0;
  const alike = (rows: string[][]) => rows.length === was.length && wide(rows) === wide(was);
  if (!alike(a) && !alike(b)) return undefined;
  // `typed` has its cells where they were; `out` has every cell of `typed` that changed put where it is in it now.
  const typed = alike(a) ? a : b;
  const out = (alike(a) ? b : a).map((row) => [...row]);
  const [row, column] = [moved(was, out), moved(turned(was), turned(out))];
  for (const [r, words] of was.entries())
    for (const [c, cell] of words.entries()) {
      const mine = typed[r]?.[c] ?? "";
      if (mine === cell) continue;
      const line = out[row(r)];
      const there = line?.[column(c)];
      if (there === undefined) return undefined;
      const laid = rebase(cell, mine, there);
      if (laid.lost) return undefined;
      line![column(c)] = laid.text;
    }
  return out;
}

/** `mine`, changed from `from`, over `now`: each thing besides the words (a kind, a tick) as `mine` has it where it was changed there, else as it is now. */
export function eitherWay<B extends object>(from: B, mine: B, now: B): B {
  const out = { ...now } as Record<string, unknown>;
  const [was, my] = [from, mine] as Record<string, unknown>[] as [Record<string, unknown>, Record<string, unknown>];
  for (const key of new Set([...Object.keys(was), ...Object.keys(my)])) {
    if (JSON.stringify(was[key]) === JSON.stringify(my[key])) continue;
    if (my[key] === undefined) delete out[key];
    else out[key] = my[key];
  }
  return out as B;
}

/** What the id of every block put beside another starts with. */
const besideOf = (which: string) => `${which.slice(0, 48)}-`;
const hash = (text: string) => [...text].reduce((h, c) => (Math.imul(h, 31) + c.codePointAt(0)!) >>> 0, 7).toString(36);

/** Where one block ends and the next begins, in the words of several looked at as one text: as they are, and where an edit cuts one. */
const END = "\0";
const CUT = "\x01";
/**
 * The blocks the words of `was` are in now that somebody else changed it: the one put beside it, which has them all; it
 * and the ones after it, where it was cut into those; or the one it was made part of. Undefined where they are in none.
 */
function went<B extends { id: string }>(was: B, order: readonly string[], blocks: Readonly<Record<string, B>>, of: Blocks<B>): B[] | undefined {
  const now = blocks[was.id];
  const says = of.says(was);
  if (!says || (now && of.says(now) === says)) return undefined;
  const words = of.words(was);
  if (!now) {
    // A letter or two can end another block by chance.
    const into = words && words.length > 2 ? order.filter((id) => of.words(blocks[id]!)?.endsWith(words)) : [];
    return into.length === 1 ? [blocks[into[0]!]!] : undefined;
  }
  const at = order.indexOf(was.id);
  // More than one can be beside it, right below.
  for (let i = at + 1; order[i]?.startsWith(besideOf(was.id)); i++) if (of.says(blocks[order[i]!]!) === says) return [blocks[order[i]!]!];
  if (words === undefined || of.words(now) === undefined) return undefined;
  // Cut by an Enter or more, and maybe written on where it was cut: all its words are still there, in order.
  const cut = [now];
  for (let i = at + 1; i < at + 8; i++) {
    const b = blocks[order[i] ?? ""];
    if (!b || of.words(b) === undefined) return undefined;
    cut.push(b);
    const all = cut.map((piece) => of.words(piece)!);
    const d = stretch(words, all.join(END));
    if (all.join("") === words || (d.to === d.from && words.length - d.from > 2)) return cut;
  }
  return undefined;
}

/**
 * Where a caret goes as the blocks `was` in a page become `now`: with the words it is in, moved by what changed before it.
 * `shown`: a block's words as the caret counts them, where that isn't as they are kept. Undefined where they are gone.
 */
export function carryCaret<B extends { id: string }>(at: { id: string; at: number }, was: B | undefined, now: readonly B[], of: Blocks<B>, shown: (b: B) => string = (b) => of.words(b) ?? ""): { id: string; at: number } | undefined {
  const there = now.find((b) => b.id === at.id);
  if (!was || (there && of.says(there) === of.says(was))) return was && there && at;
  const pieces = went(was, now.map((b) => b.id), Object.fromEntries(now.map((b) => [b.id, b])), of) ?? (there && [there]);
  if (!pieces) return undefined;
  let left = carried(shown(was), pieces.map(shown).join(END), at.at);
  for (const b of pieces) {
    if (left <= shown(b).length) return { id: b.id, at: left };
    left -= shown(b).length + END.length;
  }
  return undefined;
}
/**
 * Makes the edit's changes to blocks in `doc`, in place, and answers the ids of the blocks it changed or took away, which
 * are more than it names where words were laid together with somebody else's. A block the edit has no `from` for is
 * put or removed as it says.
 */
export function layBlocks<B extends { id: string }>(doc: { blocks: Record<string, B>; order: string[] }, edit: BlocksEdit<B>, of: Blocks<B>): Set<string> {
  const touched = new Set<string>();
  // The order is made here and set once: a file's state keeps and sends each set of it whole.
  const was = doc.order;
  let order = [...was];
  const from = new Map(edit.from?.map((b) => [b.id, b]));
  const set = (b: B) => {
    const now = doc.blocks[b.id];
    if (!now) order.push(b.id);
    if (!now || !of.same(now, b)) doc.blocks[b.id] = b;
    touched.add(b.id);
  };
  const puts = new Map(edit.put?.map((b) => [b.id, b]));
  const place = edit.place?.map((p) => ({ ...p })) ?? [];
  const joined = new Set<string>();
  // First the words that went somewhere else, a block cut in two (Enter), and two made one (Backspace), while somebody else wrote in them.
  for (const b of edit.put ?? []) {
    const [then, now] = [from.get(b.id), doc.blocks[b.id]];
    if (!then || of.same(then, b)) continue;
    const at = place.find((p) => p.after === b.id);
    const pieces = went(then, order, doc.blocks, of);
    if (pieces && pieces[0]!.id !== b.id) {
      const { id } = pieces[0]!;
      puts.delete(b.id);
      puts.set(id, { ...b, id });
      from.set(id, { ...then, id });
      if (at) at.after = id;
      continue;
    }
    const [mine, base, theirs] = [of.words(b), of.words(then), now && of.words(now)];
    if (!now || mine === undefined || base === undefined || theirs === undefined) continue;
    /** The block's words are settled: what is left to lay together is its kind and the like. */
    const settle = (words: string) => {
      puts.set(b.id, of.reworded(b, words));
      from.set(b.id, of.reworded(then, theirs));
    };
    const last = edit.remove?.find((id) => {
      const [end, now] = [from.get(id), doc.blocks[id]];
      return end && now && of.words(now) !== undefined && base + of.words(end) === mine;
    });
    if (last !== undefined) {
      const [end, their] = [of.words(from.get(last)!)!, of.words(doc.blocks[last]!)!];
      const laid = rebase(base + END + end, mine, theirs + END + their);
      if (laid.lost || laid.text.includes(END) || laid.text.length > of.max) continue;
      settle(laid.text);
      joined.add(last);
      continue;
    }
    if (theirs === base) continue;
    const made = puts.get(at?.id ?? "");
    const rest = made && !doc.blocks[made.id] && mine + of.words(made) === base ? made : undefined;
    if (!rest && !pieces) continue;
    const all = pieces ?? [now];
    const laid = rebase(base, rest ? mine + CUT + of.words(rest) : mine, all.map((piece) => of.words(piece)).join(END));
    const texts = laid.text.split(END);
    if (laid.lost || texts.length !== all.length) continue;
    for (const [i, piece] of all.entries()) {
      const [head, tail] = texts[i]!.split(CUT);
      if (piece.id === b.id) settle(head!);
      else if (head !== of.words(piece)) puts.set(piece.id, of.reworded(piece, head!));
      if (tail === undefined) continue;
      puts.set(rest!.id, of.reworded(rest!, tail));
      at!.after = piece.id;
    }
  }
  for (const b of puts.values()) {
    const [now, then] = [doc.blocks[b.id], from.get(b.id)];
    const both = !now || !then || of.same(now, then) || of.same(now, b) ? b : of.both(then, b, now);
    // Read before `b` takes its place: in a file's state `now` is that place, whatever it holds.
    const beside = now && { ...now };
    set(both ?? b);
    if (both || !beside || !of.says(beside).trim()) continue;
    // Both changed the same words. `b` stands, as whoever writes it is in it, and the block as it was goes right below,
    // under the same id on the page and in its file, so the page shows it before the file answers.
    let id = besideOf(b.id) + hash(of.says(beside));
    while (doc.blocks[id] && of.says(doc.blocks[id]!) !== of.says(beside) && id.length < 64) id += "x";
    if (doc.blocks[id]) continue;
    set({ ...beside, id });
    order.splice(order.indexOf(b.id) + 1, 0, order.pop()!);
  }
  for (const { id, after } of place) {
    if (!doc.blocks[id] || id === after || (after !== null && !doc.blocks[after])) continue;
    order = order.filter((o) => o !== id);
    order.splice(after === null ? 0 : order.indexOf(after) + 1, 0, id);
  }
  for (const id of edit.remove ?? []) {
    const [now, then] = [doc.blocks[id], from.get(id)];
    // One somebody else has written in since stays.
    if (!now || (then && of.says(now) !== of.says(then) && of.says(now).trim() && !joined.has(id))) continue;
    delete doc.blocks[id];
    touched.add(id);
    order = order.filter((o) => o !== id);
  }
  if (order.length !== was.length || order.some((o, i) => o !== was[i])) doc.order = order;
  return touched;
}
