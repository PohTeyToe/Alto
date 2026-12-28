// What a board is, for its host (host.ts) and its page (../../src/main.tsx) alike. Plain, so the page takes it without
// the host's code.
import { lay } from "alto-ui/lay";

/** A sticky's paper, in the order the page offers them. */
export const COLORS = ["yellow", "pink", "blue", "green", "purple", "gray"] as const;
export type Color = (typeof COLORS)[number];

/** `x`, `y`: where its top left corner is, in pixels from the board's. */
export type Note = { id: string; text: string; color: Color; x: number; y: number; at: number };
export type State = { notes: Note[] };

/** The longest sticky, in characters, and the most a board keeps: the page holds them all. */
export const MAX_CHARS = 2000;
export const MAX_NOTES = 200;

/**
 * Whether a sticky may be taken down by somebody who saw `saw` on it: not once somebody else has written on it since (a
 * remove can arrive long after it was pressed). Without `saw` it may.
 */
export const asSeen = (note: Pick<Note, "text">, saw?: string): boolean => typeof saw !== "string" || note.text === saw;

/** A sticky's words once `text`, changed from `from`, is written on it: what somebody else wrote since stays (alto-ui/lay). Undefined where there is no room for both. Without `from` it replaces them. */
export function written(note: Pick<Note, "text">, text: string, from?: string): string | undefined {
  const both = typeof from === "string" ? lay(from, text, note.text).text : text;
  return [...both].length > MAX_CHARS ? undefined : both;
}

/** A sticky's width, and its height at least; the board's top, under the bar, which no sticky is above; and how far one goes. */
export const SIZE = 208;
export const TOP = 56;
export const FAR = 20_000;

/** A place on the board: whole pixels, inside it. */
export const place = (x: number, y: number) => ({ x: Math.min(FAR, Math.max(0, Math.round(x))), y: Math.min(FAR, Math.max(TOP, Math.round(y))) });

/** Where a sticky goes when nobody says: the first place, in rows of four, that no other is on. */
export function freeSpot(notes: readonly Pick<Note, "x" | "y">[]): { x: number; y: number } {
  for (let i = 0; ; i++) {
    const x = 16 + (i % 4) * (SIZE + 16);
    const y = TOP + 16 + Math.floor(i / 4) * (SIZE + 16);
    if (!notes.some((n) => Math.abs(n.x - x) < SIZE / 2 && Math.abs(n.y - y) < SIZE / 2)) return { x, y };
  }
}
