// Git packfile index (.idx, version 2): 20-byte SHA-1 ordering, binary .idx
// serialization, and the per-entry table handed to the object store.

/** Compares 20-byte ids: `a` at `ai`, `b` at `bi`, from byte `from`. */
export function compareIds(a: Uint8Array, ai: number, b: Uint8Array, bi: number, from = 0): number {
  for (let k = from; k < 20; k++) {
    const d = a[ai + k] - b[bi + k];
    if (d) return d;
  }
  return 0;
}

/**
 * `n` entries (each one's 20-byte key in `keys` at `keyAt(i)`) in order of their keys, each key's entries in the order
 * they came: counted out by their keys' first two bytes, then each of those runs sorted. Ids are SHA-1s, so the runs
 * are a handful long; crafted ones are at worst one run, sorted in n log n.
 */
export function sortByKey(n: number, keys: Uint8Array, keyAt: (i: number) => number): Uint32Array {
  const runs = new Uint32Array(65537);
  for (let i = 0; i < n; i++) runs[((keys[keyAt(i)] << 8) | keys[keyAt(i) + 1]) + 1]++;
  for (let r = 0; r < 65536; r++) runs[r + 1] += runs[r];
  const order = new Uint32Array(n);
  const next = runs.slice(0, 65536);
  for (let i = 0; i < n; i++) order[next[(keys[keyAt(i)] << 8) | keys[keyAt(i) + 1]]++] = i;
  for (let r = 0; r < 65536; r++) {
    if (runs[r + 1] - runs[r] > 1) order.subarray(runs[r], runs[r + 1]).sort((a, b) => compareIds(keys, keyAt(a), keys, keyAt(b), 2) || a - b);
  }
  return order;
}

/**
 * Writes git's .idx (version 2) for `n` entries whose 20-byte ids, CRC-32s, and pack offsets are in `ids`, `crcs`, and
 * `starts`, ending with the pack's 20-byte `checksum` and the index's own SHA-1. An object sent twice is indexed once,
 * at its first place.
 */
export async function writePackIndex(
  n: number,
  ids: Uint8Array,
  crcs: Uint32Array,
  starts: Uint32Array,
  checksum: Uint8Array,
): Promise<Uint8Array> {
  const order = sortByKey(n, ids, (i) => i * 20);
  let u = 0;
  for (let k = 0; k < n; k++) if (!u || compareIds(ids, order[k] * 20, ids, order[u - 1] * 20)) order[u++] = order[k];
  const out = new Uint8Array(8 + 256 * 4 + u * 28 + 40);
  const view = new DataView(out.buffer);
  out.set([0xff, 0x74, 0x4f, 0x63, 0, 0, 0, 2]);
  const fanout = new Uint32Array(256);
  for (let k = 0; k < u; k++) fanout[ids[order[k] * 20]]++;
  for (let b = 0, total = 0; b < 256; b++) view.setUint32(8 + b * 4, (total += fanout[b]));
  let w = 8 + 256 * 4;
  for (let k = 0; k < u; k++, w += 20) out.set(ids.subarray(order[k] * 20, order[k] * 20 + 20), w);
  for (let k = 0; k < u; k++, w += 4) view.setUint32(w, crcs[order[k]]);
  for (let k = 0; k < u; k++, w += 4) view.setUint32(w, starts[order[k]]);
  out.set(checksum, w);
  out.set(new Uint8Array(await crypto.subtle.digest("SHA-1", out.subarray(0, w + 20))), w + 20);
  return out;
}

/** Each entry of a pack indexPack took in, by its place: what a server's object store (PackObjects) keeps of each. */
export interface PackEntries {
  count: number;
  /** Each one's object id, 20 bytes each. */
  ids: Uint8Array;
  /** Where each one starts; each ends where the next starts, the last at `end` (where the pack's checksum starts). */
  starts: Uint32Array;
  end: number;
  /** Each object's type, 1 to 4 (commit, tree, blob, tag): a delta's is its base's. */
  types: Uint8Array;
  /** How deep in a chain of deltas each is: 0 for a whole object. */
  depths: Uint8Array;
  /** A delta's base id, 20 bytes; undefined for a whole object. */
  baseOf(i: number): Uint8Array | undefined;
}
