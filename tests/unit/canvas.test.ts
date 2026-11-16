import { describe, expect, it } from "vitest";
import { bounds, fitRect, overlaps, placeWindow, visibleFraction, zoomAt } from "../../src/canvas/geometry";

describe("canvas geometry", () => {
  it("zooms around a fixed screen point", () => {
    const cam = { x: 100, y: 50, z: 1 };
    const next = zoomAt(cam, 2, 300, 200);
    // The world point under (300, 200) stays under it.
    const before = { x: (300 - cam.x) / cam.z, y: (200 - cam.y) / cam.z };
    expect(before.x * next.z + next.x).toBeCloseTo(300);
    expect(before.y * next.z + next.y).toBeCloseTo(200);
    expect(next.z).toBe(2);
  });

  it("clamps zoom", () => {
    expect(zoomAt({ x: 0, y: 0, z: 1 }, 100, 0, 0).z).toBe(2.5);
    expect(zoomAt({ x: 0, y: 0, z: 1 }, 0.0001, 0, 0).z).toBe(0.1);
  });

  it("fits a rect centred", () => {
    const cam = fitRect({ x: 0, y: 0, w: 1000, h: 500 }, 1100, 700, 50);
    expect(cam.z).toBe(1);
    expect(cam.x).toBe(50);
    expect(cam.y).toBe(100);
    expect(visibleFraction({ x: 0, y: 0, w: 1000, h: 500 }, cam, 1100, 700)).toBe(1);
  });

  it("places new windows in free slots right of Home", () => {
    const home = { x: 0, y: 0, w: 700, h: 800 };
    const a = placeWindow(home, [home], 900, 600, 40);
    expect(a.x).toBe(740);
    const b = placeWindow(home, [home, a], 900, 600, 40);
    expect(overlaps(a, b)).toBe(false);
    const c = placeWindow(home, [home, a, b], 900, 600, 40);
    expect(c.y).toBeGreaterThan(a.y);
    expect(bounds([home, a, b, c])!.x).toBe(0);
  });
});
