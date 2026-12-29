// Hole closing (fillIn), run in the pixels worker. All of it is copied and not mixed, which keeps it as sharp as the
// rest; where all around the hole is smooth, the colors simply run into each other.
import type { Points } from "../shared/picture";
import { half, worked, type Plane } from "./inpaint";
import type { Pixels } from "./pixels-worker";

/** The most pixels a side of what is worked on has. The copying is done at full size. */
const WORKED = 300;

/** The pixels a round brush goes over, and how far beyond them the new ones run into the old. */
function brushed({ w, h }: Pick<Pixels, "w" | "h">, points: Points, size: number): Float32Array {
  const far = new Float32Array(w * h).fill(Infinity);
  const r = size / 2;
  for (let i = 0; i < points.length; i += 2) {
    const [ax, ay] = [points[Math.max(0, i - 2)]!, points[Math.max(1, i - 1)]!];
    const [bx, by] = [points[i]!, points[i + 1]!];
    const long = (bx - ax) ** 2 + (by - ay) ** 2;
    for (let y = Math.max(0, Math.floor(Math.min(ay, by) - r - 4)); y <= Math.min(h - 1, Math.max(ay, by) + r + 4); y++)
      for (let x = Math.max(0, Math.floor(Math.min(ax, bx) - r - 4)); x <= Math.min(w - 1, Math.max(ax, bx) + r + 4); x++) {
        const t = long ? Math.min(1, Math.max(0, ((x + 0.5 - ax) * (bx - ax) + (y + 0.5 - ay) * (by - ay)) / long)) : 0;
        const d = Math.hypot(x + 0.5 - ax - t * (bx - ax), y + 0.5 - ay - t * (by - ay)) - r;
        if (d < far[y * w + x]!) far[y * w + x] = d;
      }
  }
  return far;
}

/** Fills the hole with what is around it, running into each other. */
function smooth(plane: Plane): void {
  if (!plane.hole.includes(1)) return;
  if (Math.min(plane.w, plane.h) <= 2) {
    const mean = [0, 0, 0];
    const known = plane.hole.reduce((n, is) => n + (is ? 0 : 1), 0);
    plane.hole.forEach((is, p) => !is && mean.forEach((_, c) => void (mean[c]! += plane.rgb[p * 3 + c]! / known)));
    plane.hole.forEach((is, p) => is && mean.forEach((m, c) => void (plane.rgb[p * 3 + c] = m)));
    return;
  }
  const under = half(plane);
  smooth(under);
  const { rgb, hole, w, h } = plane;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (hole[y * w + x]) for (let c = 0; c < 3; c++) rgb[(y * w + x) * 3 + c] = between(under.rgb, under.w, under.h, (x + 0.5) / 2 - 0.5, (y + 0.5) / 2 - 0.5, c);
  // Without steps where one large pixel met the next.
  const holes: number[] = [];
  hole.forEach((is, p) => is && holes.push(p));
  for (let round = 0; round < 6; round++)
    for (const p of holes) {
      const x = p % w;
      const beside = [x ? p - 1 : p, x < w - 1 ? p + 1 : p, p >= w ? p - w : p, p < w * (h - 1) ? p + w : p];
      for (let c = 0; c < 3; c++) rgb[p * 3 + c] = beside.reduce((sum, q) => sum + rgb[q * 3 + c]!, 0) / 4;
    }
}

function between(rgb: Float32Array, w: number, h: number, x: number, y: number, c: number): number {
  const [x0, y0] = [Math.min(w - 1, Math.max(0, Math.floor(x))), Math.min(h - 1, Math.max(0, Math.floor(y)))];
  const [x1, y1] = [Math.min(w - 1, x0 + 1), Math.min(h - 1, y0 + 1)];
  const [u, v] = [Math.min(1, Math.max(0, x - x0)), Math.min(1, Math.max(0, y - y0))];
  const get = (px: number, py: number) => rgb[(py * w + px) * 3 + c]!;
  return (get(x0, y0) * (1 - u) + get(x1, y0) * u) * (1 - v) + (get(x0, y1) * (1 - u) + get(x1, y1) * u) * v;
}

/** What goes over the picture where the brush went, see-through elsewhere. `points` and `size` in its pixels. */
export function fillIn(whole: Pixels, points: Points, size: number): Uint8ClampedArray<ArrayBuffer> {
  const { w, h } = whole;
  const far = brushed(whole, points, size);
  const by = Math.min(1, WORKED / Math.max(w, h));
  const plane: Plane = { w: Math.max(8, Math.round(w * by)), h: Math.max(8, Math.round(h * by)), rgb: new Float32Array(), hole: new Uint8Array() };
  plane.rgb = new Float32Array(plane.w * plane.h * 3);
  plane.hole = new Uint8Array(plane.w * plane.h);
  const [kx, ky] = [w / plane.w, h / plane.h];
  for (let y = 0; y < plane.h; y++)
    for (let x = 0; x < plane.w; x++) {
      const o = y * plane.w + x;
      let n = 0;
      for (let v = Math.floor(y * ky); v < Math.max(Math.floor(y * ky) + 1, Math.floor((y + 1) * ky)); v++)
        for (let u = Math.floor(x * kx); u < Math.max(Math.floor(x * kx) + 1, Math.floor((x + 1) * kx)); u++) {
          const p = Math.min(h - 1, v) * w + Math.min(w - 1, u);
          if (far[p]! <= 2) plane.hole[o] = 1;
          n++;
          for (let c = 0; c < 3; c++) plane.rgb[o * 3 + c]! += whole.data[p * 4 + c]!;
        }
      for (let c = 0; c < 3; c++) plane.rgb[o * 3 + c]! /= n;
    }

  plane.grain = grainOf(whole, far, plane);
  smooth(plane);
  const from = isSmooth(plane) ? undefined : worked(plane);
  // Where a copied piece is lighter or darker than what it meets, that runs out over the hole.
  const step: Plane = { ...plane, rgb: new Float32Array(plane.rgb.length), hole: new Uint8Array(plane.hole.length).fill(1) };
  if (from) {
    from.forEach((q, p) => {
      if (q < 0 || plane.hole[p]) return;
      step.hole[p] = 0;
      for (let c = 0; c < 3; c++) step.rgb[p * 3 + c] = Math.min(24, Math.max(-24, plane.rgb[p * 3 + c]! - plane.rgb[q * 3 + c]!));
    });
    smooth(step);
  }

  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      if (far[p]! >= 2) continue;
      const [px, py] = [(x + 0.5) / kx - 0.5, (y + 0.5) / ky - 0.5];
      const at = Math.min(plane.h - 1, Math.max(0, Math.round(py))) * plane.w + Math.min(plane.w - 1, Math.max(0, Math.round(px)));
      const source = from?.[at] ?? -1;
      let copy = -1;
      if (source >= 0) {
        const u = Math.round(x + ((source % plane.w) - (at % plane.w)) * kx);
        const v = Math.round(y + (Math.floor(source / plane.w) - Math.floor(at / plane.w)) * ky);
        if (u >= 0 && v >= 0 && u < w && v < h && far[v * w + u]! > 2) copy = v * w + u;
      }
      for (let c = 0; c < 3; c++) out[p * 4 + c] = copy >= 0 ? whole.data[copy * 4 + c]! + between(step.rgb, plane.w, plane.h, px, py, c) : between(plane.rgb, plane.w, plane.h, px, py, c);
      out[p * 4 + 3] = far[p]! <= 0 ? 255 : 255 * (1 - far[p]! / 2);
    }
  return out;
}

/** How rough the picture is around each pixel of `plane`: how much its own pixels, one beside the other, differ. */
function grainOf({ data, w, h }: Pixels, far: Float32Array, plane: Plane): Float32Array {
  const [kx, ky] = [w / plane.w, h / plane.h];
  const count = plane.w * plane.h;
  const [sum, n] = [new Float32Array(count), new Float32Array(count)];
  const light = (p: number) => data[p * 4]! * 0.3 + data[p * 4 + 1]! * 0.59 + data[p * 4 + 2]! * 0.11;
  for (let y = 0; y < h - 1; y++)
    for (let x = 0; x < w - 1; x++) {
      const p = y * w + x;
      if (far[p]! <= 3) continue;
      const o = Math.min(plane.h - 1, Math.floor(y / ky)) * plane.w + Math.min(plane.w - 1, Math.floor(x / kx));
      // A line's edge says little about how rough the rest is.
      sum[o]! += Math.min(40, Math.abs(light(p) - light(p + 1)) + Math.abs(light(p) - light(p + w)));
      n[o]!++;
    }
  const wide = 4;
  const all: Plane = { rgb: new Float32Array(count * 3), hole: new Uint8Array(count), w: plane.w, h: plane.h };
  for (let y = 0; y < plane.h; y++)
    for (let x = 0; x < plane.w; x++) {
      const o = y * plane.w + x;
      let [total, of] = [0, 0];
      for (let v = Math.max(0, y - wide); v <= Math.min(plane.h - 1, y + wide); v++) for (let u = Math.max(0, x - wide); u <= Math.min(plane.w - 1, x + wide); u++) (total += sum[v * plane.w + u]!), (of += n[v * plane.w + u]!);
      if (n[o]) all.rgb[o * 3] = total / of;
      else all.hole[o] = 1;
    }
  smooth(all);
  return Float32Array.from({ length: count }, (_, o) => all.rgb[o * 3]!);
}

/** Whether there is nothing around the hole but smooth color. */
function isSmooth({ rgb, hole, w, h }: Plane): boolean {
  let [sum, n] = [0, 0];
  for (let p = 0; p < w * h; p++) {
    if (hole[p]) continue;
    const [x, y] = [p % w, Math.floor(p / w)];
    let by = false;
    for (let v = Math.max(0, y - 5); v <= Math.min(h - 1, y + 5) && !by; v++) for (let u = Math.max(0, x - 5); u <= Math.min(w - 1, x + 5); u++) if (hole[v * w + u]) by = true;
    if (!by || !x || !y) continue;
    n++;
    for (let c = 0; c < 3; c++) sum += Math.abs(rgb[p * 3 + c]! - rgb[(p - 1) * 3 + c]!) + Math.abs(rgb[p * 3 + c]! - rgb[(p - w) * 3 + c]!);
  }
  return !n || sum / n < 5;
}
