// A Pages file's page, for both sides: the file keeps it (host.ts) and the page lays its own edits over it until the
// file has them (src/main.tsx). A page is a title, an icon and a cover if it has them, whether it is pinned, and blocks
// in an order. Every change is an Edit, which names blocks
// by id: two people's edits to different blocks both stay, and on one block the last one wins.
//
// A block's words are inline Markdown, so a person's bold and an agent's are the same text (src/inline.ts reads and
// writes it for the page):
//
//   **bold**   *italic*   <u>underline</u>   ~~struck~~   `code`   [words](https://example.com)
//
// A backslash before one of \ * ~ ` [ ] < writes it plainly, and a line break inside a block is "\n". A code block's
// words are plain: nothing in them is a mark. So are a sandbox's, which are an HTML page: the page shows it over its
// code, with its scripts running once a person presses Run.

export const KINDS = ["text", "h1", "h2", "h3", "bullet", "number", "todo", "quote", "code", "sandbox", "divider"] as const;
export type Kind = (typeof KINDS)[number];

/** The kinds whose text is code, kept as it is typed: no marks, no links. */
export const CODES: readonly Kind[] = ["code", "sandbox"];

/** The kinds that are rows of a list: they can be set in, under the row above. */
export const LISTS: readonly Kind[] = ["bullet", "number", "todo"];

export type Block = {
  id: string;
  kind: Kind;
  /** Its words, as inline Markdown; a code block's and a sandbox's are plain. A divider's is "". */
  text: string;
  /** A ticked to-do. */
  checked?: true;
  /** How far in a list's row is set, from 1. Left out at the edge. */
  indent?: number;
};

export type Page = {
  title: string;
  /** One emoji beside the title, or "" for none. */
  icon: string;
  /** The wallpaper over the title, by its name (alto-ui/kit/bg), or "" for none. */
  cover: string;
  /** Whether the cover flows slowly, as a wallpaper does. */
  coverMotion: boolean;
  /** Pinned, for everyone on the page. */
  pinned: boolean;
  /** The page this one is a subpage of: that page's file, by its LiveWorker's id, or "" for none. */
  parent: string;
  blocks: Record<string, Block>;
  order: string[];
};

export type Edit = {
  title?: string;
  /** "" takes it away. */
  icon?: string;
  /** "" takes it away. */
  cover?: string;
  coverMotion?: boolean;
  pinned?: boolean;
  /** "" makes it a page of its own. */
  parent?: string;
  /** Blocks that are new or changed, whole. A new one goes last unless `place` names it. */
  put?: Block[];
  /** Where blocks go, one after another: after that block, or first (null). One whose `after` is gone stays where it is. */
  place?: { id: string; after: string | null }[];
  remove?: string[];
};

// `chars` is all the blocks' text together. The file's host loads the whole page (SQLite's rows, then its blocks) and
// builds a browser's snapshot of it: about 6 bytes a character in CJK, so 2,000,000 is some 13 MB of a 128 MB isolate.
export const MAX = { title: 200, text: 20_000, blocks: 2000, chars: 2_000_000, indent: 4 };

/** One emoji, as a person sees it: its parts joined, with its skin tone or flag. */
const EMOJI = /^\p{Extended_Pictographic}[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\u200d\ufe0f]{0,15}$|^\p{Regional_Indicator}{2}$/u;
const COVER = /^[a-z0-9-]{1,32}$/;

const ID = /^[\w-]{1,64}$/;
const list = (value: unknown, what: string): unknown[] => {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > MAX.blocks) throw new Error(`${what} is a list of at most ${MAX.blocks}.`);
  return value;
};
const id = (value: unknown): string => {
  if (typeof value !== "string" || !ID.test(value)) throw new Error("A block's id is 1 to 64 letters, digits, - or _.");
  return value;
};

/** A block as the page keeps it, from what a caller sent: only what its kind holds, so two that look alike are alike. */
export function block(input: unknown): Block {
  const b = (typeof input === "object" && input ? input : {}) as { [K in keyof Block]?: unknown };
  const kind = KINDS.find((k) => k === b.kind);
  if (!kind) throw new Error(`A block's kind is one of ${KINDS.join(", ")}.`);
  if (kind === "divider") return { id: id(b.id), kind, text: "" };
  const text = b.text ?? "";
  if (typeof text !== "string" || text.length > MAX.text) throw new Error(`A block holds at most ${MAX.text.toLocaleString("en-US")} characters.`);
  const indent = LISTS.includes(kind) && Number.isInteger(b.indent) ? Math.min(Math.max(b.indent as number, 0), MAX.indent) : 0;
  return { id: id(b.id), kind, text, ...(kind === "todo" && b.checked === true && { checked: true as const }), ...(indent > 0 && { indent }) };
}

/** Whether two blocks hold the same. */
export const same = (a: Block | undefined, b: Block | undefined): boolean => a === b || (!!a && !!b && a.id === b.id && a.kind === b.kind && a.text === b.text && a.checked === b.checked && a.indent === b.indent);

/**
 * An Edit read from what a caller sent, for the page it is about to change: only what a page holds, within MAX, and
 * nothing empty. Throws an Error that says what is wrong with it.
 */
export function readEdit(input: unknown, page: Page): Edit {
  const e = (typeof input === "object" && input ? input : {}) as { [K in keyof Edit]?: unknown };
  const edit: Edit = {};
  if (e.title !== undefined) {
    if (typeof e.title !== "string" || e.title.length > MAX.title || e.title.includes("\n")) throw new Error(`A title is one line of at most ${MAX.title} characters.`);
    edit.title = e.title;
  }
  if (e.icon !== undefined) {
    if (typeof e.icon !== "string" || (e.icon && !EMOJI.test(e.icon))) throw new Error("An icon is one emoji.");
    edit.icon = e.icon;
  }
  if (e.cover !== undefined) {
    if (typeof e.cover !== "string" || (e.cover && !COVER.test(e.cover))) throw new Error("A cover is a wallpaper's name: up to 32 lowercase letters, digits or -.");
    edit.cover = e.cover;
  }
  if (e.parent !== undefined) {
    if (typeof e.parent !== "string" || !/^[\w.:-]{0,128}$/.test(e.parent)) throw new Error("A parent is another page's file, by its id.");
    edit.parent = e.parent;
  }
  for (const flag of ["coverMotion", "pinned"] as const) {
    if (e[flag] === undefined) continue;
    if (typeof e[flag] !== "boolean") throw new Error(`${flag} is true or false.`);
    edit[flag] = e[flag];
  }
  const put = list(e.put, "put").map(block);
  const place = list(e.place, "place").map((p) => {
    const { id: which, after } = (typeof p === "object" && p ? p : {}) as { id?: unknown; after?: unknown };
    return { id: id(which), after: after === null || after === undefined ? null : id(after) };
  });
  const remove = list(e.remove, "remove").map(id);
  const made = new Set(put.filter((b) => !page.blocks[b.id]).map((b) => b.id));
  if (page.order.length + made.size - new Set(remove.filter((r) => page.blocks[r])).size > MAX.blocks) throw new Error(`A page holds at most ${MAX.blocks.toLocaleString("en-US")} blocks.`);
  // What the blocks it names hold after it, less what they held. One that doesn't grow the page is let through, so a
  // page already past MAX.chars can be trimmed.
  const sizes = new Map(put.map((b) => [b.id, b.text.length]));
  for (const r of remove) sizes.set(r, 0);
  const grows = [...sizes].reduce((sum, [b, n]) => sum + n - (page.blocks[b]?.text.length ?? 0), 0);
  if (grows > 0 && page.order.reduce((sum, b) => sum + (page.blocks[b]?.text.length ?? 0), 0) + grows > MAX.chars)
    throw new Error(`A page holds at most ${MAX.chars.toLocaleString("en-US")} characters. Start another page for the rest.`);
  if (put.length) edit.put = put;
  if (place.length) edit.place = place;
  if (remove.length) edit.remove = remove;
  return edit;
}

/** Makes the edit in `page`, in place. Making it twice changes nothing more, so a browser lays its own over what the file has. */
export function apply(page: Page, edit: Edit): void {
  if (edit.title !== undefined && edit.title !== page.title) page.title = edit.title;
  if (edit.icon !== undefined && edit.icon !== page.icon) page.icon = edit.icon;
  if (edit.cover !== undefined && edit.cover !== page.cover) page.cover = edit.cover;
  if (edit.coverMotion !== undefined && edit.coverMotion !== page.coverMotion) page.coverMotion = edit.coverMotion;
  if (edit.pinned !== undefined && edit.pinned !== page.pinned) page.pinned = edit.pinned;
  if (edit.parent !== undefined && edit.parent !== page.parent) page.parent = edit.parent;
  // The order is made here and set once: the file's state keeps and sends each set of it whole.
  const was = page.order;
  let order = [...was];
  for (const b of edit.put ?? []) {
    if (!page.blocks[b.id]) order.push(b.id);
    if (!same(page.blocks[b.id], b)) page.blocks[b.id] = b;
  }
  for (const { id, after } of edit.place ?? []) {
    if (!page.blocks[id] || id === after || (after !== null && !page.blocks[after])) continue;
    order = order.filter((o) => o !== id);
    order.splice(after === null ? 0 : order.indexOf(after) + 1, 0, id);
  }
  const gone = new Set((edit.remove ?? []).filter((id) => page.blocks[id]));
  for (const id of gone) delete page.blocks[id];
  if (gone.size) order = order.filter((o) => !gone.has(o));
  if (order.length !== was.length || order.some((o, i) => o !== was[i])) page.order = order;
}

/** Of the ids in both lists, the ones that changed place: all but the most that kept their order (a longest rising run). */
function moved(before: string[], after: string[]): Set<string> {
  const at = new Map(before.map((id, i) => [id, i]));
  const places = after.flatMap((id) => at.get(id) ?? []);
  // Patience sorting: ends[k] is where in `places` the best run of k + 1 ends; from[i] is the one before i in its run.
  const ends: number[] = [];
  const from: number[] = [];
  places.forEach((place, i) => {
    let lo = 0;
    for (let hi = ends.length; lo < hi; ) {
      const mid = (lo + hi) >> 1;
      if (places[ends[mid]!]! < place) lo = mid + 1;
      else hi = mid;
    }
    from[i] = lo ? ends[lo - 1]! : -1;
    ends[lo] = i;
  });
  const kept = new Set<number>();
  for (let i = ends.at(-1) ?? -1; i >= 0; i = from[i]!) kept.add(places[i]!);
  return new Set(places.filter((place) => !kept.has(place)).map((place) => before[place]!));
}

/**
 * What turns the blocks `before` into `after`: the ones that are new or differ, where the new and moved ones go, and
 * the ones that went. Only those are placed, so someone else's moves of other blocks stay.
 */
export function diff(before: Block[], after: Block[]): Edit {
  const was = new Map(before.map((b) => [b.id, b]));
  const ids = new Set(after.map((b) => b.id));
  const shifted = moved(before.map((b) => b.id), after.map((b) => b.id));
  const put = after.filter((b) => !same(was.get(b.id), b));
  const place = after.flatMap((b, i) => (shifted.has(b.id) || !was.has(b.id) ? [{ id: b.id, after: after[i - 1]?.id ?? null }] : []));
  const remove = before.filter((b) => !ids.has(b.id)).map((b) => b.id);
  return { ...(put.length && { put }), ...(place.length && { place }), ...(remove.length && { remove }) };
}
