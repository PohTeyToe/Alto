// A board shared by a link (main.tsx LinkBoard): one text in the Alto cloud with no owner, which anyone who has the
// link opens and changes, signed in or not (@alto-os/sdk LiveText). A write replaces the whole text and the last one
// wins, so two people changing the board at once would undo each other: here is what keeps both. The text carries
// when each item was last changed and what was removed, and what arrives is merged with what is here, item by item,
// the newer winning. A stamp is never behind what the page has seen (stampNow), whatever its clock says. A page whose merge has more than what it was sent writes it back, so everyone ends on the same board.
import { DEFAULTS, itemOf, settingsOf, type Item, type Settings } from "../backend/src/board";

/**
 * A board as its link's text has it. `at`: when each item was last changed, by its id (ms). `gone`: when one was
 * removed. `images`: each picture's data, by the name its item has: the text holds those an item shows.
 */
export type Linked = { items: Item[]; settings: Settings; settingsAt: number; at: Record<string, number>; gone: Record<string, number>; images: Record<string, string> };

/** The most a link's text holds, a little under the cloud's 512 KB, in characters. */
export const LINK_CHARS = 480_000;
/** The longest a picture's data is on a board shared by link, so a few fit beside the drawing. */
export const LINK_IMAGE_CHARS = 90_000;
/** How many removals are remembered: enough that someone away for a while doesn't bring back what was removed. */
const GONE = 1000;

export const EMPTY: Linked = { items: [], settings: DEFAULTS, settingsAt: 0, at: {}, gone: {}, images: {} };

const record = <T,>(v: unknown, ok: (x: unknown) => x is T): Record<string, T> => Object.fromEntries(Object.entries((v ?? {}) as Record<string, unknown>).filter((e): e is [string, T] => ok(e[1])));
const isNumber = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const isString = (x: unknown): x is string => typeof x === "string";

/** By name, so the same entries are the same text whoever writes them. */
const sorted = <T,>(entries: [string, T][]) => Object.fromEntries(entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
/** Lowest first, and two at the same height by name: the same board is in the same order on every page. */
const piled = (items: Item[]) => [...items].sort((a, b) => a.z - b.z || (a.id < b.id ? -1 : 1));

/** The board a text is, with what isn't a board's left out: any text opens, an empty or a strange one as an empty board. */
export function parse(text: string): Linked {
  let raw: Partial<Record<keyof Linked, unknown>> = {};
  try {
    raw = (JSON.parse(text) ?? {}) as typeof raw;
  } catch {
    // Not a board's text: an empty board.
  }
  const items = (Array.isArray(raw.items) ? raw.items : []).flatMap((item) => {
    const made = itemOf(item);
    return typeof made === "string" || made.z === undefined ? [] : [made];
  });
  const settings = settingsOf(raw.settings);
  return { items: piled(items), settings: { ...DEFAULTS, ...(typeof settings === "string" ? {} : settings) }, settingsAt: isNumber(raw.settingsAt) ? raw.settingsAt : 0, at: record(raw.at, isNumber), gone: record(raw.gone, isNumber), images: record(raw.images, isString) };
}

/**
 * The text of a board: its items and settings, the pictures its items show, and the newest removals. The same board
 * is the same text on every page, so a page can tell whether what it was sent lacks anything it has.
 */
export function textOf(board: Linked): string {
  const shown = new Set(board.items.flatMap((i) => (i.kind === "image" ? [i.image] : [])));
  const here = new Set(board.items.map((i) => i.id));
  const gone = Object.entries(board.gone).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, GONE);
  return JSON.stringify({
    items: piled(board.items).map((item) => sorted(Object.entries(item))),
    settings: sorted(Object.entries(board.settings)),
    settingsAt: board.settingsAt,
    at: sorted(Object.entries(board.at).filter(([id]) => here.has(id))),
    gone: sorted(gone),
    images: sorted(Object.entries(board.images).filter(([id]) => shown.has(id))),
  });
}

/**
 * The stamp for a change made here now: the clock, or past every stamp this page has seen if that is later. Pages'
 * clocks differ, and a page whose clock is behind would otherwise lose each change and removal to older ones from a
 * page whose clock is ahead.
 */
export function stampNow(board: Linked): number {
  let seen = board.settingsAt;
  for (const t of Object.values(board.at)) seen = Math.max(seen, t);
  for (const t of Object.values(board.gone)) seen = Math.max(seen, t);
  return Math.max(Date.now(), seen + 1);
}

/**
 * `mine` and `theirs` as one board: each item as whoever changed it last has it, one removed after its last change
 * gone, the settings of whoever set them last. An item both have at the same moment stays the one here, so nothing
 * that didn't change is drawn again.
 */
export function merge(mine: Linked, theirs: Linked): Linked {
  const gone: Record<string, number> = { ...mine.gone };
  for (const [id, t] of Object.entries(theirs.gone)) gone[id] = Math.max(gone[id] ?? 0, t);
  const a = new Map(mine.items.map((i) => [i.id, i]));
  const b = new Map(theirs.items.map((i) => [i.id, i]));
  const at: Record<string, number> = {};
  const items: Item[] = [];
  for (const id of new Set([...a.keys(), ...b.keys()])) {
    const ta = a.has(id) ? (mine.at[id] ?? 0) : -1;
    const tb = b.has(id) ? (theirs.at[id] ?? 0) : -1;
    const t = Math.max(ta, tb);
    // Removed since it last changed: gone. Changed since it was removed (an undo put it back): the removal is forgotten.
    if ((gone[id] ?? -1) >= t) continue;
    delete gone[id];
    items.push(tb > ta ? b.get(id)! : a.get(id)!);
    at[id] = t;
  }
  const newer = theirs.settingsAt > mine.settingsAt;
  return { items: piled(items), settings: newer ? theirs.settings : mine.settings, settingsAt: newer ? theirs.settingsAt : mine.settingsAt, at, gone, images: { ...theirs.images, ...mine.images } };
}
