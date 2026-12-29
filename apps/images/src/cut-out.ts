// Background removal (cutOut), run in the pixels worker. The same picture and settings give the same pixels on every page,
// so only the settings are kept in the file.
//
// 1. The colors in the upper corners are the background's, and the ones along the edges that go on from them, as a sky
//    does. What else is at an edge is often the subject.
// 2. From the edges in, a pixel that is near enough to the ones beside it, and to those colors, is background too, so it
//    follows a shadow or a gradient and stops at the subject.
// 3. Along the line between both a pixel is part one, part the other: how much of each is worked out from the colors on
//    either side, and what it had of the background goes from its color as well, so no pale rim is left.
import type { Cut } from "../shared/picture";
import type { Pixels } from "./pixels-worker";

// The first two steps look at the picture in at most this many pixels, the last at all of it.
const LOOKED_AT = 1_000_000;

const LINEAR = Float32Array.from({ length: 256 }, (_, i) => (i / 255 <= 0.04045 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4));
/** Colors as far apart as they look (OKLab), three numbers each. */
function seen(rgba: Uint8ClampedArray): Float32Array {
  const out = new Float32Array((rgba.length / 4) * 3);
  for (let i = 0, o = 0; i < rgba.length; i += 4, o += 3) {
    const [r, g, b] = [LINEAR[rgba[i]!]!, LINEAR[rgba[i + 1]!]!, LINEAR[rgba[i + 2]!]!];
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    out[o] = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
    out[o + 1] = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
    out[o + 2] = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  }
  return out;
}

/** The picture in fewer pixels, each the mean of those it stands for. */
function smaller({ data, w, h }: Pixels, to: number): Pixels {
  const by = Math.min(1, Math.sqrt(to / (w * h)));
  if (by === 1) return { data, w, h };
  const [sw, sh] = [Math.max(1, Math.round(w * by)), Math.max(1, Math.round(h * by))];
  const out = new Uint8ClampedArray(sw * sh * 4);
  for (let y = 0; y < sh; y++) {
    const [y0, y1] = [Math.floor((y * h) / sh), Math.max(Math.floor((y * h) / sh) + 1, Math.floor(((y + 1) * h) / sh))];
    for (let x = 0; x < sw; x++) {
      const [x0, x1] = [Math.floor((x * w) / sw), Math.max(Math.floor((x * w) / sw) + 1, Math.floor(((x + 1) * w) / sw))];
      let [r, g, b, a, n] = [0, 0, 0, 0, 0];
      for (let v = y0; v < y1; v++)
        for (let u = x0; u < x1; u++, n++) {
          const i = (v * w + u) * 4;
          const alpha = data[i + 3]!;
          r += data[i]! * alpha;
          g += data[i + 1]! * alpha;
          b += data[i + 2]! * alpha;
          a += alpha;
        }
      const o = (y * sw + x) * 4;
      if (a) [out[o], out[o + 1], out[o + 2]] = [r / a, g / a, b / a];
      out[o + 3] = a / n;
    }
  }
  return { data: out, w: sw, h: sh };
}

const FAR = 0.055;
const CLEAR = 16;

/** `plain`: its background is one color, which goes cleanly. `gone`: the share of the picture that went. */
export function cutOut(whole: Pixels, { reach, inside }: Cut): { data: Uint8ClampedArray<ArrayBuffer>; plain: boolean; gone: number } {
  const small = smaller(whole, LOOKED_AT);
  const { w, h } = small;
  const count = w * h;
  const lab = seen(small.data);
  const clear = (p: number) => small.data[p * 4 + 3]! < CLEAR;
  const apart = (p: number, l: number, a: number, b: number) => Math.hypot(lab[p * 3]! - l, lab[p * 3 + 1]! - a, lab[p * 3 + 2]! - b);

  // The background's colors.
  type Found = { l: number; a: number; b: number; n: number };
  const colors = (of: number[]): Found[] => {
    const found: Found[] = [];
    for (const p of of) {
      if (clear(p)) continue;
      const near = found.find((c) => apart(p, c.l, c.a, c.b) < FAR);
      if (!near) found.length < 64 && found.push({ l: lab[p * 3]!, a: lab[p * 3 + 1]!, b: lab[p * 3 + 2]!, n: 1 });
      else {
        near.n++;
        near.l += (lab[p * 3]! - near.l) / near.n;
        near.a += (lab[p * 3 + 1]! - near.a) / near.n;
        near.b += (lab[p * 3 + 2]! - near.b) / near.n;
      }
    }
    return found.sort((a, b) => b.n - a.n);
  };
  const [corners, rim]: [number[], number[]] = [[], []];
  const thick = Math.max(1, Math.round(Math.min(w, h) * 0.008));
  for (let i = 0; i < thick; i++) {
    for (let x = 0; x < w; x++) (x < w * 0.14 || x >= w * 0.86 ? corners : rim).push(i * w + x);
    for (let y = thick; y < h; y++) (y < h * 0.14 ? corners : rim).push(y * w + i, y * w + w - 1 - i);
  }
  const solid = corners.filter((p) => !clear(p)).length;
  // See-through there, it was cut out before: only what is see-through is background.
  const grounds = solid < corners.length / 2 ? [] : colors(corners).filter((c) => c.n > solid * 0.12);
  if (grounds.length) {
    const others = colors(rim).filter((c) => c.n > rim.length * 0.02);
    for (let i = 0; i < grounds.length; i++) for (const c of others) if (!grounds.includes(c) && Math.hypot(c.l - grounds[i]!.l, c.a - grounds[i]!.a, c.b - grounds[i]!.b) < 0.09) grounds.push(c);
  }
  const all = [...corners, ...rim];
  const plain = all.filter((p) => clear(p) || (grounds[0] && apart(p, grounds[0].l, grounds[0].a, grounds[0].b) < FAR)).length > all.length * 0.9;
  const near = 0.02 + (reach / 100) ** 1.5 * 0.28;
  /** How far each pixel is from the background's colors. */
  const off = new Float32Array(count);
  for (let p = 0; p < count; p++) off[p] = clear(p) ? 0 : grounds.reduce((least, c) => Math.min(least, apart(p, c.l, c.a, c.b)), 9);

  // From the edges in. `ref`: the color the background had on the way to each pixel.
  const ground = new Uint8Array(count);
  const ref = new Float32Array(count * 3);
  const queue = new Int32Array(count);
  let [head, tail] = [0, 0];
  const enter = (p: number, l: number, a: number, b: number) => {
    ground[p] = 1;
    [ref[p * 3], ref[p * 3 + 1], ref[p * 3 + 2]] = [l, a, b];
    queue[tail++] = p;
  };
  const seed = (p: number) => !ground[p] && off[p]! < near * 1.2 && enter(p, lab[p * 3]!, lab[p * 3 + 1]!, lab[p * 3 + 2]!);
  for (let x = 0; x < w; x++) (seed(x), seed((h - 1) * w + x));
  for (let y = 0; y < h; y++) (seed(y * w), seed(y * w + w - 1));
  while (head < tail) {
    const p = queue[head++]!;
    const x = p % w;
    const [l, a, b] = [ref[p * 3]!, ref[p * 3 + 1]!, ref[p * 3 + 2]!];
    for (const q of [x ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) {
      if (q < 0 || q >= count || ground[q]) continue;
      if (clear(q)) enter(q, l, a, b);
      else if (off[q]! < near * 2.2 && apart(q, l, a, b) < near && (clear(p) || apart(q, lab[p * 3]!, lab[p * 3 + 1]!, lab[p * 3 + 2]!) < near * 0.8 + 0.01)) enter(q, l * 0.92 + lab[q * 3]! * 0.08, a * 0.92 + lab[q * 3 + 1]! * 0.08, b * 0.92 + lab[q * 3 + 2]! * 0.08);
    }
  }
  /** Goes over each group of touching pixels that `are` something. */
  const groups = (are: (p: number) => boolean, each: (group: Int32Array) => void) => {
    const been = new Uint8Array(count);
    for (let start = 0; start < count; start++) {
      if (been[start] || !are(start)) continue;
      let [from, to] = [0, 1];
      queue[0] = start;
      been[start] = 1;
      while (from < to) {
        const p = queue[from++]!;
        const x = p % w;
        for (const q of [x ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w])
          if (q >= 0 && q < count && !been[q] && are(q)) {
            been[q] = 1;
            queue[to++] = q;
          }
      }
      each(queue.subarray(0, to));
    }
  };
  // Inside, only what is as even as the background: a light spot on the subject isn't.
  if (inside) groups((p) => !ground[p] && off[p]! < near * 0.5, (group) => group.length >= Math.max(6, count * 0.00001) && group.reduce((sum, p) => sum + off[p]!, 0) < group.length * near * 0.2 && group.forEach((p) => void (ground[p] = 1)));
  // Specks that are hardly another color were noise in the background.
  groups((p) => !ground[p], (group) => group.length < Math.max(5, count * 0.00003) && group.every((p) => off[p]! < near * 2.5) && group.forEach((p) => void (ground[p] = 1)));

  // The line between both.
  const around = (p: number, r: number, each: (q: number, far: number) => void) => {
    const [x, y] = [p % w, Math.floor(p / w)];
    for (let v = Math.max(0, y - r); v <= Math.min(h - 1, y + r); v++) for (let u = Math.max(0, x - r); u <= Math.min(w - 1, x + r); u++) each(v * w + u, Math.hypot(u - x, v - y));
  };
  const rgb = small.data;
  /** 1 where a pixel can be part of both, and 2 where its color is surely the subject's: inside it, or as far from the background as a thin line gets. */
  const kind = new Uint8Array(count);
  let gone = 0;
  for (let p = 0; p < count; p++) {
    gone += ground[p]!;
    let mixed = false;
    around(p, 2, (q) => {
      if (ground[q] !== ground[p]) mixed = true;
    });
    if (mixed) kind[p] = 1;
    if (ground[p]) continue;
    let [touches, most] = [false, true];
    around(p, 1, (q) => {
      if (ground[q]) touches = true;
      if (off[q]! > off[p]! + 0.004) most = false;
    });
    if (!touches || most) kind[p]! |= 2;
  }

  const data = new Uint8ClampedArray(whole.data);
  const [kx, ky] = [w / whole.w, h / whole.h];
  let last = -1;
  /** The background's color by the pixel, and the subject's it can be. */
  const back = [0, 0, 0];
  let fronts: { r: number; g: number; b: number; far: number }[] = [];
  for (let y = 0, i = 0; y < whole.h; y++) {
    for (let x = 0; x < whole.w; x++, i += 4) {
      const p = Math.min(h - 1, Math.floor((y + 0.5) * ky)) * w + Math.min(w - 1, Math.floor((x + 0.5) * kx));
      if (!(kind[p]! & 1)) {
        if (ground[p]) data[i + 3] = 0;
        continue;
      }
      if (p !== last) {
        last = p;
        let n = 0;
        back.fill(0);
        fronts = [];
        around(p, 4, (q, far) => {
          if (ground[q] && !clear(q)) {
            const weight = kind[q]! & 1 ? 1 : 6;
            n += weight;
            for (let c = 0; c < 3; c++) back[c]! += rgb[q * 4 + c]! * weight;
          } else if (kind[q]! & 2) fronts.push({ r: rgb[q * 4]!, g: rgb[q * 4 + 1]!, b: rgb[q * 4 + 2]!, far });
        });
        if (n) for (let c = 0; c < 3; c++) back[c]! /= n;
        else fronts = [];
      }
      if (!fronts.length) {
        if (ground[p]) data[i + 3] = 0;
        continue;
      }
      const [r, g, b] = [data[i]!, data[i + 1]!, data[i + 2]!];
      const [br, bg, bb] = back as [number, number, number];
      let [share, cost] = [ground[p] ? 0 : 1, Infinity];
      let front = fronts[0]!;
      for (const f of fronts) {
        const [dr, dg, db] = [f.r - br, f.g - bg, f.b - bb];
        const long = dr * dr + dg * dg + db * db;
        if (long < 150) continue;
        const part = Math.min(1, Math.max(0, ((r - br) * dr + (g - bg) * dg + (b - bb) * db) / long));
        const rest = Math.hypot(r - br - part * dr, g - bg - part * dg, b - bb - part * db);
        const price = rest / 12 + f.far * 0.35 + (1 - part) * 0.8;
        if (price < cost) [share, cost, front] = [part, price, f];
      }
      share = Math.min(1, Math.max(0, (share - 0.07) / 0.86));
      data[i + 3] = Math.round(data[i + 3]! * share);
      if (!share || share === 1) continue;
      const solid = Math.max(share, 0.25);
      data[i] = Math.min(255, Math.max(0, (r - (1 - solid) * br) / solid)) * 0.7 + front.r * 0.3;
      data[i + 1] = Math.min(255, Math.max(0, (g - (1 - solid) * bg) / solid)) * 0.7 + front.g * 0.3;
      data[i + 2] = Math.min(255, Math.max(0, (b - (1 - solid) * bb) / solid)) * 0.7 + front.b * 0.3;
    }
  }
  return { data, plain, gone: gone / count };
}
