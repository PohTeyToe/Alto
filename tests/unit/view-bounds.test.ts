import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const { viewBounds } = require("../../apps/desktop/view-bounds.cjs");

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

// The native view (whole points) must cover the pane (fractional CSS px times
// the page zoom) on every side, by less than a point.
function expectCovers(b: Rect, pane: Rect, pageZoom: number) {
  const left = pane.x * pageZoom;
  const top = pane.y * pageZoom;
  const right = (pane.x + pane.width) * pageZoom;
  const bottom = (pane.y + pane.height) * pageZoom;
  for (const v of [b.x, b.y, b.width, b.height]) expect(Number.isInteger(v)).toBe(true);
  expect(b.x).toBeLessThanOrEqual(left + 1e-6);
  expect(b.y).toBeLessThanOrEqual(top + 1e-6);
  expect(b.x + b.width).toBeGreaterThanOrEqual(right - 1e-6);
  expect(b.y + b.height).toBeGreaterThanOrEqual(bottom - 1e-6);
  expect(left - b.x).toBeLessThan(1);
  expect(top - b.y).toBeLessThan(1);
  expect(b.x + b.width - right).toBeLessThan(1);
  expect(b.y + b.height - bottom).toBeLessThan(1);
}

describe("desktop: Browser view bounds", () => {
  it("covers the pane at canvas zooms 0.67, 1 and 1.5, at fractional positions", () => {
    const base = { x: 123.4, y: 87.6, width: 640, height: 420 };
    for (const canvas of [0.67, 1, 1.5]) {
      for (const dx of [0, 0.1, 0.25, 0.5, 0.49, 0.51, 0.75, 0.99]) {
        for (const pageZoom of [1, 1.1, 0.9]) {
          const pane = { x: base.x * canvas + dx, y: base.y * canvas + dx / 3, width: base.width * canvas, height: base.height * canvas };
          expectCovers(viewBounds(pane, pageZoom), pane, pageZoom);
        }
      }
    }
  });

  it("is exact for whole-pixel panes", () => {
    expect(viewBounds({ x: 10, y: 20, width: 300, height: 200 }, 1)).toEqual({ x: 10, y: 20, width: 300, height: 200 });
    expect(viewBounds({ x: 10, y: 20, width: 300, height: 200 }, 1.1)).toEqual({ x: 11, y: 22, width: 330, height: 220 });
  });

  it("rounding each value alone would leave a sliver; this doesn't", () => {
    // x 10.4 → 10, width 100.4 → 100: right edge 110 short of 110.8.
    const pane = { x: 10.4, y: 5.4, width: 100.4, height: 50.4 };
    const b = viewBounds(pane, 1);
    expect(b).toEqual({ x: 10, y: 5, width: 101, height: 51 });
    expectCovers(b, pane, 1);
  });

  it("treats junk as zero", () => {
    expect(viewBounds({ x: "a", y: null, width: -5, height: Number.NaN }, 1)).toEqual({ x: 0, y: 0, width: 0, height: 0 });
  });
});
