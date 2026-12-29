// Multi-scale exemplar inpainting for fillIn: in a small picture, piece after piece from the rim in, first where a line
// runs into the hole, so that it goes on (Criminisi's way); then in larger ones, where each pixel looks for a better place
// to come from near the one it had (PatchMatch).
const FIRST = 150;
const R = 3;

/** `grain`: how rough the picture is around each pixel, and in the hole about as rough as around that. */
export type Plane = { rgb: Float32Array; hole: Uint8Array; grain?: Float32Array; w: number; h: number };

/** What a piece as rough as the place it goes to is worth. Without it smooth ones win: they are never far off. */
const GRAIN = 5;
const rougher = (grain: Float32Array | undefined, p: number, q: number) => (grain ? GRAIN * (grain[p]! - grain[q]!) ** 2 : 0);

/** Half as large. A pixel is of the hole when most of what it stands for is. */
export function half({ rgb, hole, grain, w, h }: Plane): Plane {
  const [sw, sh] = [Math.max(1, w >> 1), Math.max(1, h >> 1)];
  const to: Plane = { rgb: new Float32Array(sw * sh * 3), hole: new Uint8Array(sw * sh), grain: grain && new Float32Array(sw * sh), w: sw, h: sh };
  for (let y = 0; y < sh; y++)
    for (let x = 0; x < sw; x++) {
      const o = y * sw + x;
      let n = 0;
      for (const p of [y * 2 * w + x * 2, y * 2 * w + Math.min(w - 1, x * 2 + 1), Math.min(h - 1, y * 2 + 1) * w + x * 2, Math.min(h - 1, y * 2 + 1) * w + Math.min(w - 1, x * 2 + 1)]) {
        if (hole[p]) continue;
        n++;
        for (let c = 0; c < 3; c++) to.rgb[o * 3 + c]! += rgb[p * 3 + c]!;
      }
      if (n < 2) to.hole[o] = 1;
      if (grain) to.grain![o] = grain[y * 2 * w + x * 2]!;
      if (n) for (let c = 0; c < 3; c++) to.rgb[o * 3 + c]! /= n;
    }
  return to;
}

/** Where each pixel in and right around the hole takes its own from: a pixel's number, or -1. */
function matched(plane: Plane, was: Int32Array, wasW: number, chance: () => number): Int32Array | undefined {
  const { rgb, hole, grain, w, h } = plane;
  const near = (p: number) => {
    const [x, y] = [p % w, Math.floor(p / w)];
    for (let v = Math.max(0, y - R); v <= Math.min(h - 1, y + R); v++) for (let u = Math.max(0, x - R); u <= Math.min(w - 1, x + R); u++) if (hole[v * w + u]) return true;
    return false;
  };
  const targets: number[] = [];
  const sources: number[] = [];
  const good = new Uint8Array(w * h);
  for (let p = 0; p < w * h; p++) {
    const [x, y] = [p % w, Math.floor(p / w)];
    if (near(p)) targets.push(p);
    else if (x >= R && y >= R && x < w - R && y < h - R) (sources.push(p), (good[p] = 1));
  }
  if (sources.length < 20) return undefined;
  // What is known counts for more than what is still a guess, and that for less the further in it is.
  const sure = new Float32Array(w * h).fill(1);
  for (let deep = 1, edge = targets.filter((p) => hole[p]), left = new Set(edge); left.size; deep++) {
    edge = [...left].filter((p) => [p % w ? p - 1 : p, p % w < w - 1 ? p + 1 : p, p - w, p + w].some((q) => q >= 0 && q < w * h && !left.has(q)));
    if (!edge.length) break;
    for (const p of edge) sure[p] = Math.max(0.02, 0.55 * 0.8 ** deep);
    for (const p of edge) left.delete(p);
  }
  const from = new Int32Array(w * h).fill(-1);
  const price = new Float32Array(w * h);
  /** How unlike the pieces around two pixels are, or more than `most`. */
  const unlike = (p: number, q: number, most: number): number => {
    const [x, y] = [p % w, Math.floor(p / w)];
    let [sum, n] = [0, 0];
    for (let v = -R; v <= R; v++) {
      if (y + v < 0 || y + v >= h) continue;
      for (let u = -R; u <= R; u++) {
        if (x + u < 0 || x + u >= w) continue;
        const [a, b] = [p + v * w + u, q + v * w + u];
        const weight = sure[a]!;
        n += weight;
        sum += weight * ((rgb[a * 3]! - rgb[b * 3]!) ** 2 + (rgb[a * 3 + 1]! - rgb[b * 3 + 1]!) ** 2 + (rgb[a * 3 + 2]! - rgb[b * 3 + 2]!) ** 2);
      }
      if (sum > most * (2 * R + 1) ** 2) return Infinity;
    }
    return sum / n + rougher(grain, p, q);
  };
  const any = () => sources[Math.floor(chance() * sources.length)]!;
  const holes = targets.filter((p) => hole[p]);
  for (const p of targets) {
    const [x, y] = [p % w, Math.floor(p / w)];
    const old = was[Math.min(was.length / wasW - 1, y >> 1) * wasW + Math.min(wasW - 1, x >> 1)]!;
    const q = old < 0 ? -1 : (Math.floor(old / wasW) * 2 + (y & 1)) * w + (old % wasW) * 2 + (x & 1);
    from[p] = q >= 0 && good[q] ? q : any();
  }
  for (const p of holes) for (let c = 0; c < 3; c++) rgb[p * 3 + c] = rgb[from[p]! * 3 + c]!;
  for (let round = 0; round < 3; round++) {
    for (const p of targets) price[p] = unlike(p, from[p]!, Infinity);
    for (let pass = 0; pass < 4; pass++) {
      const back = pass % 2 === 1;
      for (let i = 0; i < targets.length; i++) {
        const p = targets[back ? targets.length - 1 - i : i]!;
        const step = back ? 1 : -1;
        const attempt = (q: number) => {
          if (q < 0 || q >= w * h || !good[q] || q === from[p]) return;
          const cost = unlike(p, q, price[p]!);
          if (cost < price[p]!) [price[p], from[p]] = [cost, q];
        };
        const x = p % w;
        if (x + step >= 0 && x + step < w && from[p + step]! >= 0) attempt(from[p + step]! - step);
        if (p + step * w >= 0 && p + step * w < w * h && from[p + step * w]! >= 0) attempt(from[p + step * w]! - step * w);
        for (let wide = Math.max(w, h); wide >= 1; wide /= 2) {
          const q = from[p]!;
          const u = Math.min(w - 1 - R, Math.max(R, (q % w) + Math.round((chance() * 2 - 1) * wide)));
          const v = Math.min(h - 1 - R, Math.max(R, Math.floor(q / w) + Math.round((chance() * 2 - 1) * wide)));
          attempt(v * w + u);
        }
      }
    }
    for (const p of holes) for (let c = 0; c < 3; c++) rgb[p * 3 + c] = rgb[from[p]! * 3 + c]!;
  }
  return from;
}

/** Closes the hole from small to large, and says where each pixel of it comes from. */
export function worked(plane: Plane): Int32Array | undefined {
  // The same picture is closed over the same way on every page.
  let state = 7;
  const chance = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const sizes = [plane];
  while (Math.max(sizes[0]!.w, sizes[0]!.h) > FIRST) sizes.unshift(half(sizes[0]!));
  let from = begun(sizes[0]!);
  for (let i = 1; i < sizes.length && from; i++) from = matched(sizes[i]!, from, sizes[i - 1]!.w, chance);
  return from;
}

/** Closes the hole piece after piece, and says where each pixel of it comes from. Undefined where there is too little to take from. */
function begun({ rgb, hole, grain, w, h }: Plane): Int32Array | undefined {
  const from = new Int32Array(w * h).fill(-1);
  /** How sure each pixel is: known, or as much as what it was put beside. */
  const sure = Float32Array.from(hole, (is) => (is ? 0 : 1));
  const left = new Set<number>();
  hole.forEach((is, p) => is && left.add(p));
  const sources: number[] = [];
  for (let y = R; y < h - R; y++)
    for (let x = R; x < w - R; x++) {
      let whole = true;
      for (let v = -R; v <= R && whole; v++) for (let u = -R; u <= R; u++) if (hole[(y + v) * w + x + u]) whole = false;
      if (whole) sources.push(y * w + x);
    }
  if (sources.length < 20) return undefined;
  // The colors right around the hole. A piece with others would bring back what was just taken out, or something else like it.
  const rim: number[][] = [];
  hole.forEach((is, p) => {
    if (is) return;
    const [x, y] = [p % w, Math.floor(p / w)];
    for (let v = Math.max(0, y - 4); v <= Math.min(h - 1, y + 4); v++)
      for (let u = Math.max(0, x - 4); u <= Math.min(w - 1, x + 4); u++) {
        if (!hole[v * w + u]) continue;
        const near = rim.find(([r, g, b]) => Math.hypot(rgb[p * 3]! - r!, rgb[p * 3 + 1]! - g!, rgb[p * 3 + 2]! - b!) < 30);
        if (near) near[3]!++;
        else rim.push([rgb[p * 3]!, rgb[p * 3 + 1]!, rgb[p * 3 + 2]!, 1]);
        return;
      }
  });
  const usual = rim.filter(([, , , n]) => n! > 2);
  const strange = Float32Array.from(hole, (_, p) => Math.max(0, Math.min(...usual.map(([r, g, b]) => Math.hypot(rgb[p * 3]! - r!, rgb[p * 3 + 1]! - g!, rgb[p * 3 + 2]! - b!))) - 30) ** 2);
  const light = (p: number) => rgb[p * 3]! * 0.3 + rgb[p * 3 + 1]! * 0.59 + rgb[p * 3 + 2]! * 0.11;
  /** The pixels of the piece around `p` that the picture has. */
  const piece = (p: number): number[] => {
    const [x, y] = [p % w, Math.floor(p / w)];
    const all: number[] = [];
    for (let v = -R; v <= R; v++) for (let u = -R; u <= R; u++) if (x + u >= 0 && x + u < w && y + v >= 0 && y + v < h) all.push(v * w + u);
    return all;
  };
  /** How much a piece is next: how much of it is known, and how strongly a line runs into the hole there. */
  const due = (p: number): number => {
    const x = p % w;
    const [l, r, t, b] = [x ? p - 1 : p, x < w - 1 ? p + 1 : p, p >= w ? p - w : p, p < w * (h - 1) ? p + w : p];
    const [nx, ny] = [Number(left.has(r)) - Number(left.has(l)), Number(left.has(b)) - Number(left.has(t))];
    const long = Math.hypot(nx, ny) || 1;
    const all = piece(p);
    let [known, line] = [0, 0];
    for (const d of all) {
      const q = p + d;
      known += sure[q]!;
      const qx = q % w;
      if (left.has(q) || !qx || qx === w - 1 || q < w || q >= w * (h - 1) || left.has(q - 1) || left.has(q + 1) || left.has(q - w) || left.has(q + w)) continue;
      const [gx, gy] = [light(q + 1) - light(q - 1), light(q + w) - light(q - w)];
      line = Math.max(line, Math.abs(-gy * (nx / long) + gx * (ny / long)));
    }
    return (known / all.length) * (line + 4);
  };
  while (left.size) {
    let [next, most] = [-1, -1];
    for (const p of left) {
      const x = p % w;
      if (!((x && !left.has(p - 1)) || (x < w - 1 && !left.has(p + 1)) || (p >= w && !left.has(p - w)) || (p < w * (h - 1) && !left.has(p + w)))) continue;
      const is = due(p);
      if (is > most) [next, most] = [p, is];
    }
    if (next < 0) return undefined;
    const all = piece(next);
    const known = all.filter((d) => !left.has(next + d));
    const missing = all.filter((d) => left.has(next + d));
    const [x, y] = [next % w, Math.floor(next / w)];
    let [best, least] = [sources[0]!, Infinity];
    for (const q of sources) {
      // Of two that are as good, the nearer one.
      let sum = known.length * (Math.hypot((q % w) - x, Math.floor(q / w) - y) * 0.6 + rougher(grain, next, q));
      for (const d of known) {
        const [a, b] = [(next + d) * 3, (q + d) * 3];
        sum += sure[next + d]! * ((rgb[a]! - rgb[b]!) ** 2 + (rgb[a + 1]! - rgb[b + 1]!) ** 2 + (rgb[a + 2]! - rgb[b + 2]!) ** 2);
        if (sum >= least) break;
      }
      if (sum < least) for (const d of missing) sum += strange[q + d]!;
      if (sum < least) [best, least] = [q, sum];
    }
    const now = known.reduce((sum, d) => sum + sure[next + d]!, 0) / all.length;
    for (const d of all) {
      const p = next + d;
      if (!left.delete(p)) continue;
      from[p] = best + d;
      sure[p] = now;
      for (let c = 0; c < 3; c++) rgb[p * 3 + c] = rgb[(best + d) * 3 + c]!;
    }
  }
  return from;
}
