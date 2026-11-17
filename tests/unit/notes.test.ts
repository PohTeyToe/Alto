import { describe, expect, it } from "vitest";
import { contains, fitNote, moveNote, noteBounds, type Note } from "../../src/canvas/notes";

describe("canvas notes geometry", () => {
  const rect: Note = { id: "r", type: "rect", x: 10, y: 20, w: 100, h: 50 };
  const arrow: Note = { id: "a", type: "arrow", x1: 100, y1: 0, x2: 0, y2: 40 };
  const pen: Note = { id: "p", type: "pen", points: [[0, 0], [10, 5, 0.5], [20, -5]] };

  it("bounds every kind", () => {
    expect(noteBounds(rect)).toEqual({ x: 10, y: 20, w: 100, h: 50 });
    expect(noteBounds(arrow)).toEqual({ x: 0, y: 0, w: 100, h: 40 });
    expect(noteBounds(pen)).toEqual({ x: 0, y: -5, w: 20, h: 10 });
  });

  it("moves, keeping pen pressure", () => {
    expect(moveNote(rect, 5, -5)).toMatchObject({ x: 15, y: 15 });
    expect(moveNote(arrow, 1, 2)).toMatchObject({ x1: 101, y1: 2, x2: 1, y2: 42 });
    expect((moveNote(pen, 1, 1) as Extract<Note, { type: "pen" }>).points).toEqual([[1, 1], [11, 6, 0.5], [21, -4]]);
  });

  it("resizes into a new box", () => {
    expect(fitNote(rect, noteBounds(rect), { x: 0, y: 0, w: 200, h: 100 })).toMatchObject({ x: 0, y: 0, w: 200, h: 100 });
    const p = fitNote(pen, noteBounds(pen), { x: 0, y: 0, w: 40, h: 20 }) as Extract<Note, { type: "pen" }>;
    expect(p.points[2]).toEqual([40, 0]);
    const t: Note = { id: "t", type: "text", x: 0, y: 0, text: "hi", size: 20 };
    expect(fitNote(t, { x: 0, y: 0, w: 20, h: 26 }, { x: 5, y: 5, w: 40, h: 52 })).toMatchObject({ x: 5, y: 5, size: 40 });
  });

  it("knows what a frame holds", () => {
    expect(contains({ x: 0, y: 0, w: 100, h: 100 }, { x: 10, y: 10, w: 50, h: 50 })).toBe(true);
    expect(contains({ x: 0, y: 0, w: 100, h: 100 }, { x: 60, y: 10, w: 50, h: 50 })).toBe(false);
  });
});
