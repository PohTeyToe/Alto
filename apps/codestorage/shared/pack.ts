// A packfile's index (git's .idx, version 2), worked out as `git index-pack`
// does: each object inflated as the pack is walked, each delta applied to its
// base, each object's id its SHA-1. No object is held past `max` bytes: an
// object's size is checked in its entry's header before it is inflated, and
// again while it inflates (a header can lie); a delta's result size is checked
// before it is applied, and again while it is. So a pack of a few hundred KB
// that inflates to gigabytes is refused having held at most `max` of it.
// (isomorphic-git's indexPack inflates every object whole first.) A whole
// blob past `max` (up to `blobMax`: a real repository's GIF or video) is
// named as it inflates, a window at a time, never held whole; so nothing may
// build on one, since a delta needs its base whole.
//
// Nor may taking in one pack be more work than `budget` (PACK_BUDGET), counted
// in bytes a delta copies, each time the work is done (an object made again
// for another delta, again): every byte a delta copies, every byte inflated
// (INFLATE_COST), every byte of zlib data read to inflate it (READ_COST),
// every deflate block past an object's first (BLOCK_COST), every byte of the
// pack fetched from where it's stored (FETCH_COST), and OBJECT_COST for each
// object, for what one costs besides its bytes. A few hundred KB of deltas that each copy 16 MB from
// their base would otherwise make hundreds of gigabytes, minutes of CPU. Past
// it the pack is refused, before that work is done. zlib data longer than its
// object could need (padding, which costs more than its bytes) is refused as
// it's read (inflateInto).
//
// A pack is taken whole: every delta's base is in it. A thin pack (deltas on
// objects the repository holds) is refused, as the server says no-thin, which
// git honours; so no chain of deltas runs from one pack into another (pushes
// would grow one without end, and reading its newest object would make every
// one of them again). Nor may a chain be more than DEPTH_MAX deltas deep.
//
// The pack itself is read a part at a time from where it's stored (a
// PackSource: a push's, as it came, in the repository's SQLite), a few parts
// held at once, so a pack of 100 MB is never held whole.
//
// What it keeps of each object is in typed arrays, a few dozen bytes each, not
// an object of its own: a 12 MB pack can hold a million tiny objects. Objects
// it makes are made in buffers it gives back once nothing holds them (Pool):
// deltas that each make 16 MB churn a few, not a new one each.
//
// It writes nothing: the caller keeps the pack and stores this index once both
// are known good.
import { ZStream, zlibInflateInit2 } from "pako";
import {
  applyDelta,
  bad,
  BLOB,
  BLOCK_COST,
  bytesSource,
  crcOn,
  deltaSizes,
  INFLATE_COST,
  inflateInto,
  MB,
  mb,
  OBJECT_COST,
  OFS_DELTA,
  PackError,
  PackReader,
  READ_COST,
  REF_DELTA,
  tooBig,
  TYPES,
  type Base,
  type ObjectType,
  type PackSource,
} from "./pack-format";
import { compareIds, sortByKey, writePackIndex, type PackEntries } from "./pack-index";
import { Sha1 } from "./sha1";

/**
 * The most work taking in one pack may be (see the top). A LiveWorker has 5 s of CPU a request (LIMITS.cpuMs).
 * In workerd on an M-series Mac, the slowest pack taken in took 1.1 s (250k tiny objects), and packs
 * past it (deltas that each copy 1 or 16 MB, 16 MB blobs of zeros, a 16 MB blob of 65k dynamic blocks or behind 2 MB
 * of empty ones made again for each of 40 deltas, 500k tiny objects) were refused within 1 s; the slowest kind, one
 * block of 16 MB of 3-byte matches made again for each of 60 deltas, in 1.9 s. Honest pushes of 11 MB of real
 * histories (27 of them, six repositories, 3.5k to 37k objects each) counted at most 1.0 GB and took at most 0.9 s.
 */
const PACK_BUDGET = 2048 * MB;

/**
 * The deepest a chain of deltas may be: git's own (pack.depth), which pack-objects keeps to even for deltas it reuses,
 * so git never sends deeper. Reading an object at the end of a chain makes each object up it.
 */
const DEPTH_MAX = 50;

/**
 * What a byte of the pack fetched from where it's stored costs, besides reading it (READ_COST): a part is copied out
 * of SQLite whole, so a delta whose base is far behind it costs that part again once it's let go.
 */
const FETCH_COST = 1;

/** What a byte of a blob too big to hold costs to name as it inflates, besides inflating it: Sha1 runs at about 430 MB/s. */
const HASH_COST = 7;

/** How much of a blob too big to hold is made at a time. */
const WINDOW = 256 * 1024;

/** Objects in buffers of their own, given back to a Pool once nothing holds them; smaller ones are left to the runtime. */
const POOL_MIN = 64 * 1024;

const enc = new TextEncoder();
const overBudget = () => new PackError("this pack is more work to take in than one push may be: push fewer commits at a time");
const tooBigBase = (size: number, max: number) =>
  new PackError(`a delta builds on a blob of ${mb(size, Math.ceil)}, over the ${mb(max, Math.floor)} limit for a delta's base: repack with git -c core.bigFileThreshold=${Math.floor(max / MB)}m repack -adF, then push again`);

/**
 * Buffers for objects, given back once nothing holds them, so the next of about their size is made in one: the runtime
 * collects a buffer let go late, and counts it against the Worker's memory meanwhile. In local workerd, 128 deltas on
 * one base that each made 16 MB, each in a buffer of its own, raised its memory by 134 MB (the review saw a gigabyte);
 * made in these, by 41 MB. Each is a little larger than the object it was made for, so an object a few bytes larger
 * fits; at most `most` bytes of them wait to be taken again.
 */
class Pool {
  private free: ArrayBuffer[] = [];
  private freeBytes = 0;
  private mine = new WeakSet<ArrayBuffer>();
  constructor(private most: number) {}

  /** `n` bytes, not zeroed. */
  take(n: number): Uint8Array<ArrayBuffer> {
    if (n < POOL_MIN) return new Uint8Array(n);
    let best = -1;
    for (let i = 0; i < this.free.length; i++) {
      const size = this.free[i].byteLength;
      if (size >= n && size <= n + (n >> 2) && (best < 0 || size < this.free[best].byteLength)) best = i;
    }
    if (best >= 0) {
      const [b] = this.free.splice(best, 1);
      this.freeBytes -= b.byteLength;
      return new Uint8Array(b, 0, n);
    }
    const b = new ArrayBuffer(n + (n >> 4));
    this.mine.add(b);
    return new Uint8Array(b, 0, n);
  }

  /** Lets go of every buffer waiting to be taken again. */
  drain() {
    this.free = [];
    this.freeBytes = 0;
  }

  /** Gives back the buffer `view` is in, if it's one of these and nothing holds it. */
  give(view: Uint8Array) {
    const b = view.buffer as ArrayBuffer;
    if (!this.mine.has(b) || this.free.includes(b) || b.byteLength > this.most) return;
    while (this.free.length && this.freeBytes + b.byteLength > this.most) this.freeBytes -= this.free.shift()!.byteLength;
    this.free.push(b);
    this.freeBytes += b.byteLength;
  }
}

/** A buffer (from `pool`) for an object of `size` bytes with git's "<type> <size>\0" in front (what its id hashes); where the object starts. */
function objectBuffer(pool: Pool, type: ObjectType, size: number): [Uint8Array<ArrayBuffer>, number] {
  const head = enc.encode(`${type} ${size}\0`);
  const out = pool.take(head.byteLength + size);
  out.set(head);
  return [out, head.byteLength];
}

/** A growable list of 32-bit numbers. */
class List {
  a = new Uint32Array(64);
  n = 0;
  push(x: number) {
    if (this.n === this.a.length) {
      const b = new Uint32Array(this.a.length * 2);
      b.set(this.a);
      this.a = b;
    }
    this.a[this.n++] = x;
  }
}

/** An object in hand while a pack is indexed: held by `refs` places (the objects kept, those held, the one in hand, a caller); at none, its buffer goes back to the pool. */
type Held = Base & { refs: number; whole?: Uint8Array };

/**
 * The index of `pack` (bytes held whole, or a PackSource read a part at a time). Every object, inflated or made from a
 * delta, is at most `max` bytes, but a whole blob, which may be `blobMax` (default `max`): one past `max` is named as
 * it inflates and never held, so a delta on it is refused. No chain of deltas is deeper than DEPTH_MAX; a larger
 * object, a deeper chain, a delta whose base isn't in the pack (a thin pack), a pack that makes more than `budget` (see
 * the top), or one that's malformed throws PackError. Besides the object being made and its base, objects stay in
 * memory for deltas to build on up to `max` bytes; one let go is made again when a delta needs it.
 */
export async function indexPack(
  input: Uint8Array | PackSource,
  { max, blobMax = max }: { max: number; blobMax?: number },
): Promise<{ idx: Uint8Array; entries: PackEntries }> {
  const keep = max;
  let spent = 0;
  /** Counts `bytes` and `objects` against the budget, before the work. */
  const spend = (bytes: number, objects = 0) => {
    spent += bytes + objects * OBJECT_COST;
    if (spent > PACK_BUDGET) throw overBudget();
  };
  // Each part fetched from where the pack is stored is counted: a pack held whole is one part, fetched once.
  const pack = new PackReader(input instanceof Uint8Array ? bytesSource(input) : input, (bytes) => spend(FETCH_COST * bytes));
  if (pack.size < 32 || pack.byte(0) !== 0x50 || pack.byte(1) !== 0x41 || pack.byte(2) !== 0x43 || pack.byte(3) !== 0x4b) throw bad("no PACK header");
  const head = new DataView(pack.bytes(0, 12).slice().buffer);
  const version = head.getUint32(4);
  if (version !== 2 && version !== 3) throw bad(`version ${version}`);
  if (pack.size - 20 >= 2 ** 31) throw bad("over 2 GB");
  const count = head.getUint32(8);
  const end = pack.size - 20;

  /** The zlib stream each object is inflated with, started again for each. */
  const strm = new ZStream();
  zlibInflateInit2(strm, 15);
  /** Buffers for objects and deltas: two objects, and a delta, are in hand at a time, past what's kept and held. */
  const pool = new Pool(2 * max + (max >> 2));
  const own = (o: Held) => {
    o.refs++;
    return o;
  };
  /** One place lets go of `o`; once none holds it, its buffer is the pool's again. */
  const drop = (o: Held | undefined) => {
    if (o && --o.refs === 0) pool.give(o.whole ?? o.bytes);
  };

  // Each entry, by its place in the pack: where it starts, its kind (as its header gives), its base (an entry's place;
  // -1 for none, or a ref-delta's until its base is found), how many deflate blocks its zlib data has, how deep in a
  // chain of deltas it is (0 for a whole object), and its id once known. An
  // entry takes at least 9 bytes of the pack (a header byte, the least zlib) and OBJECT_COST of the budget, so a count
  // past either is never set aside.
  let cap = Math.max(1, Math.min(count, Math.floor((end - 12) / 9) + 1, Math.floor(PACK_BUDGET / OBJECT_COST) + 1));
  let starts = new Uint32Array(cap);
  let kinds = new Uint8Array(cap);
  let bases = new Int32Array(cap);
  let blocks = new Uint32Array(cap);
  /** Each entry's CRC-32, of its header and zlib data, for the index. */
  let crcs = new Uint32Array(cap);
  let depths = new Uint8Array(cap);
  /** Each object's type, once known (a delta's is its base's). */
  let types = new Uint8Array(cap);
  let ids = new Uint8Array(cap * 20);
  const grow = (to = cap * 2) => {
    cap = to;
    const more = <T extends Uint32Array | Uint8Array | Int32Array>(a: T, size: number): T => {
      const b = new (a.constructor as new (n: number) => T)(size);
      b.set(a);
      return b;
    };
    [starts, kinds, bases, blocks, crcs, depths, types, ids] = [more(starts, cap), more(kinds, cap), more(bases, cap), more(blocks, cap), more(crcs, cap), more(depths, cap), more(types, cap), more(ids, cap * 20)];
  };
  /** The ref-deltas, by entry, and each one's base id (20 bytes each, in the order they came). */
  const refs = new List();
  let refIds = new Uint8Array(20 * 64);

  /** An entry's header at `at` (already walked): its kind, the size it gives, and where its data starts. */
  const headerAt = (at: number): [number, number, number] => {
    let c = pack.byte(at++);
    const kind = (c >> 4) & 7;
    let size = c & 15;
    for (let shift = 4; c & 0x80; shift += 7) {
      c = pack.byte(at++);
      size += (c & 0x7f) * 2 ** shift;
    }
    if (kind === OFS_DELTA) while (pack.byte(at++) & 0x80);
    else if (kind === REF_DELTA) at += 20;
    return [kind, size, at];
  };

  /** Names entry `i`'s object (`out`, from its git header on) by its id. */
  const name = async (i: number, out: Uint8Array) => {
    ids.set(new Uint8Array(await crypto.subtle.digest("SHA-1", out as BufferSource)), i * 20);
  };

  // Through the pack: each entry's header, its data inflated (to find where it ends, never past `max`), each whole
  // object named; each delta's base found (an ofs-delta's by its place, a ref-delta's later by its id), refused
  // already if it says it makes more than `max`.
  /** Where a blob too big to hold is made, a part at a time. */
  let window: Uint8Array<ArrayBuffer> | undefined;
  let n = 0;
  let deltas = 0;
  let at = 12;
  for (let i = 0; i < count; i++) {
    if (at >= end) throw bad("fewer objects than its header gives");
    if (n === cap) grow();
    const start = at;
    let c = pack.byte(at++);
    const kind = (c >> 4) & 7;
    let size = c & 15;
    for (let shift = 4; c & 0x80; shift += 7) {
      if (at >= end) throw bad("an object's header is cut off");
      // As git's: past 64 bits a size is too long (and in JS would run to Infinity, or NaN, which passes the cap).
      if (shift >= 64) throw bad("an object's size is too long");
      c = pack.byte(at++);
      size += (c & 0x7f) * 2 ** shift;
    }
    starts[n] = start;
    kinds[n] = kind;
    types[n] = kind < OFS_DELTA ? kind : 0;
    bases[n] = -1;
    if (kind === OFS_DELTA) {
      c = pack.byte(at++);
      let back = c & 0x7f;
      while (c & 0x80) {
        if (at >= end) throw bad("an object's header is cut off");
        c = pack.byte(at++);
        back = (back + 1) * 128 + (c & 0x7f);
      }
      // The entry that starts there: entries are in the order they start.
      const base = start - back;
      let lo = 0;
      let hi = n;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (starts[mid] < base) lo = mid + 1;
        else hi = mid;
      }
      if (lo >= n || starts[lo] !== base) throw bad("a delta's base isn't an object in the pack");
      bases[n] = lo;
    } else if (kind === REF_DELTA) {
      if (at + 20 > end) throw bad("an object's header is cut off");
      if (refIds.byteLength < (refs.n + 1) * 20) {
        const more = new Uint8Array(refIds.byteLength * 2);
        more.set(refIds);
        refIds = more;
      }
      refIds.set(pack.bytes(at, at + 20), refs.n * 20);
      refs.push(n);
      at += 20;
    } else if (!TYPES[kind]) throw bad(`an object of unknown type ${kind}`);
    const limit = kind === BLOB ? Math.max(max, blobMax) : max;
    if (size > limit) throw tooBig(kind < OFS_DELTA ? `a ${TYPES[kind]}` : "a delta", size, limit);
    spend(INFLATE_COST * size, 1);
    const data = at;
    // Its CRC-32: the header here, its zlib data as it's inflated.
    const crc = { c: crcOn(-1, pack.bytes(start, data)) };
    // Its blocks counted as they're read, and kept for each time it's inflated again.
    const entry = n;
    const block = () => {
      blocks[entry]++;
      spend(BLOCK_COST);
    };
    // Each inflated into a buffer given back once it's named or checked: the walk keeps none of them. A blob too big to
    // hold is named a window at a time as it inflates.
    if (kind === BLOB && size > max) {
      spend(HASH_COST * size);
      const sha = new Sha1().update(enc.encode(`blob ${size}\0`));
      window ??= new Uint8Array(WINDOW);
      at = inflateInto(strm, pack, at, window, 0, block, end, { size, take: (part) => sha.update(part) }, crc);
      ids.set(sha.digest(), n * 20);
    } else if (kind < OFS_DELTA) {
      const [out, from] = objectBuffer(pool, TYPES[kind]!, size);
      at = inflateInto(strm, pack, at, out, from, block, end, undefined, crc);
      await name(n, out);
      pool.give(out);
    } else {
      const delta = pool.take(size);
      at = inflateInto(strm, pack, at, delta, 0, block, end, undefined, crc);
      const made = deltaSizes(delta)[1];
      pool.give(delta);
      if (made > max) throw tooBig("an object made from a delta", made, max);
      deltas++;
    }
    // What it read is known once it's read: the pack's own bytes, once each on this walk.
    spend(READ_COST * (at - data));
    crcs[n] = (crc.c ^ -1) >>> 0;
    n++;
  }
  if (at !== end) throw bad("bytes past its last object");

  // The deltas on each entry: ofs-deltas by their base's place (kids, kidsAt[i] to kidsAt[i + 1]), ref-deltas by
  // their base's id (sorted by it, so one id's are together, found by halving), each in the order they came.
  const kidsAt = new Uint32Array(n + 1);
  for (let i = 0; i < n; i++) if (kinds[i] === OFS_DELTA) kidsAt[bases[i] + 1]++;
  for (let i = 0; i < n; i++) kidsAt[i + 1] += kidsAt[i];
  const kids = new Uint32Array(kidsAt[n]);
  {
    const next = kidsAt.slice(0, n);
    for (let i = 0; i < n; i++) if (kinds[i] === OFS_DELTA) kids[next[bases[i]]++] = i;
  }
  const byRef = sortByKey(refs.n, refIds, (k) => k * 20);
  const refsSorted = new Uint32Array(refs.n);
  /** Each one's base id, at k × 20 in sorted order. */
  const refsAt = new Uint32Array(refs.n);
  for (let k = 0; k < refs.n; k++) [refsSorted[k], refsAt[k]] = [refs.a[byRef[k]], byRef[k] * 20];
  const refTaken = new Uint8Array(refs.n);
  /** The run of ref-deltas on `id` (20 bytes at `idAt`) not taken yet, taken: [from, to). */
  const takeRefs = (id: Uint8Array, idAt: number): [number, number] => {
    let lo = 0;
    let hi = refs.n;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (compareIds(refIds, refsAt[mid], id, idAt) < 0) lo = mid + 1;
      else hi = mid;
    }
    let to = lo;
    while (to < refs.n && compareIds(refIds, refsAt[to], id, idAt) === 0) to++;
    if (lo === to || refTaken[lo]) return [0, 0];
    refTaken.fill(1, lo, to);
    return [lo, to];
  };

  // Bases held while the deltas below them are made (`held` bytes), and objects kept for a delta that may need them, by
  // entry. Together at most `keep` bytes, each counted a kilobyte more for what holding it costs besides its bytes.
  // Each holds the object it has (Held.refs).
  const holding = new Map<number, Held>();
  let held = 0;
  const kept = new Map<number, Held>();
  let keptBytes = 0;
  const cost = (b: Base) => b.bytes.byteLength + 1024;
  const remember = (key: number, b: Held) => {
    own(b);
    const had = kept.get(key);
    if (had) {
      kept.delete(key);
      keptBytes -= cost(had);
      drop(had);
    }
    kept.set(key, b);
    keptBytes += cost(b);
    for (const [k, old] of kept) {
      if (keptBytes + held <= keep) break;
      kept.delete(k);
      keptBytes -= cost(old);
      drop(old);
    }
  };
  /** The object kept or held for `key`, if any, still theirs: own() it to keep it. */
  const recall = (key: number) => {
    const b = kept.get(key);
    if (!b) return holding.get(key);
    kept.delete(key);
    kept.set(key, b);
    return b;
  };

  /** Where entry `i` ends: where the next starts. */
  const endOf = (i: number) => (i + 1 < n ? starts[i + 1] : end);
  /** Counts inflating entry `i` again: what it makes, and all of its zlib data and blocks, read again. */
  const spendInflate = (i: number, size: number, data: number) => spend(INFLATE_COST * size + READ_COST * (endOf(i) - data) + BLOCK_COST * blocks[i], 1);
  /** Its blocks were counted on the walk. */
  const counted = () => {};

  /** Delta `i` inflated and applied to `base`: its object, held by the caller. */
  const madeFrom = (i: number, base: Base): Held => {
    const [, size, data] = headerAt(starts[i]);
    spendInflate(i, size, data);
    const delta = pool.take(size);
    inflateInto(strm, pack, data, delta, 0, counted);
    spend(deltaSizes(delta)[1]);
    const [out, from] = applyDelta(delta, base.bytes, max, (size) => objectBuffer(pool, base.type, size));
    pool.give(delta);
    return { type: base.type, bytes: out.subarray(from), whole: out, refs: 1 };
  };
  /**
   * An object named before, kept or made again, held by the caller: up its chain of bases to one in hand (kept, or a
   * whole object), then down, each made from the one before. The base first, then its delta:
   * inflated before, each delta down a chain would be held at once.
   */
  const objectOf = async (i: number): Promise<Held> => {
    const got = recall(i);
    if (got) return own(got);
    const chain = new List();
    let base: Held | undefined;
    for (let e = i; ; ) {
      chain.push(e);
      if (kinds[e] < OFS_DELTA) break;
      // Named, so its base was found.
      e = bases[e];
      base = recall(e);
      if (base) {
        own(base);
        break;
      }
    }
    for (let k = chain.n - 1; k >= 0; k--) {
      const e = chain.a[k];
      let next: Held;
      if (kinds[e] < OFS_DELTA) {
        const [kind, size, data] = headerAt(starts[e]);
        // Only a blob too big to hold is past `max` (the walk refused any other): a delta would need it whole.
        if (size > max) throw tooBigBase(size, max);
        spendInflate(e, size, data);
        const [out, from] = objectBuffer(pool, TYPES[kind]!, size);
        inflateInto(strm, pack, data, out, from, counted);
        next = { type: TYPES[kind]!, bytes: out.subarray(from), whole: out, refs: 1 };
      } else {
        next = madeFrom(e, base!);
        drop(base);
      }
      remember(e, next);
      base = next;
    }
    return base!;
  };

  // Each delta made from its base, then the deltas on it, depth first, as git's index-pack does. A base stays in hand
  // while its deltas are made, and while the deltas under one of them are if more of its own are left and there's room;
  // else it's let go (kept, if there's room) and got again for the next. The way down is a stack of what's left of each
  // base's deltas (from, to: kids, then ref-deltas), in typed arrays too; one whose last delta is being descended into
  // is done, so a chain of deltas a million long is one level of it.
  let made = 0;
  const F = 7; // base (an entry), kids from/to, ref-deltas from/to, next, held
  let stack = new Int32Array(F * 64);
  const descend = async (root: number, start: Held | undefined, kidsFrom: number, kidsTo: number, refsFrom: number, refsTo: number) => {
    /** The base the next delta is made from, held here. */
    let hand = start && own(start);
    let top = 0;
    const push = (base: number, a: number, b: number, c: number, d: number) => {
      if ((top + 1) * F > stack.length) {
        const more = new Int32Array(stack.length * 2);
        more.set(stack);
        stack = more;
      }
      stack.set([base, a, b, c, d, 0, 0], top * F);
      top++;
    };
    push(root, kidsFrom, kidsTo, refsFrom, refsTo);
    while (top) {
      const f = (top - 1) * F;
      const base = stack[f];
      const ofsN = stack[f + 2] - stack[f + 1];
      const total = ofsN + stack[f + 4] - stack[f + 3];
      const k = stack[f + 5];
      if (k >= total) {
        top--;
        drop(hand);
        hand = undefined;
        continue;
      }
      if (!hand) {
        if (stack[f + 6]) {
          // Its own again, from what's held.
          hand = holding.get(base)!;
          holding.delete(base);
          held -= cost(hand);
          stack[f + 6] = 0;
        } else hand = await objectOf(base);
      }
      stack[f + 5] = k + 1;
      const e = k < ofsN ? kids[stack[f + 1] + k] : refsSorted[stack[f + 3] + k - ofsN];
      if (kinds[e] === REF_DELTA) bases[e] = base;
      const depth = depths[base] + 1;
      if (depth > DEPTH_MAX) throw new PackError(`this pack's deltas chain more than ${DEPTH_MAX} deep: push with git -c pack.depth=${DEPTH_MAX}`);
      depths[e] = depth;
      types[e] = TYPES.indexOf(hand.type);
      const out = madeFrom(e, hand);
      await name(e, out.whole!);
      made++;
      const [rFrom, rTo] = takeRefs(ids, e * 20);
      if (kidsAt[e] === kidsAt[e + 1] && rFrom === rTo) {
        drop(out);
        continue;
      }
      // Down to the deltas on `e`, with its object in hand.
      const last = k + 1 >= total;
      if (last) {
        top--;
        drop(hand);
      } else if (held + cost(hand) <= keep) {
        holding.set(base, hand);
        held += cost(hand);
        stack[f + 6] = 1;
      } else {
        remember(base, hand);
        drop(hand);
      }
      hand = out;
      push(e, kidsAt[e], kidsAt[e + 1], rFrom, rTo);
    }
  };
  for (let i = 0; i < n; i++) {
    if (kinds[i] >= OFS_DELTA) continue;
    const [rFrom, rTo] = takeRefs(ids, i * 20);
    if (kidsAt[i] < kidsAt[i + 1] || rFrom < rTo) await descend(i, recall(i), kidsAt[i], kidsAt[i + 1], rFrom, rTo);
  }
  // A ref-delta whose base no object here is: on one the repository holds, as a thin pack's are.
  if (made !== deltas && refTaken.includes(0)) throw new PackError("a thin pack isn't taken here: push it whole (without --thin)");
  if (made !== deltas) throw bad("a delta's base is missing");

  const idx = await writePackIndex(n, ids, crcs, starts, pack.bytes(end, end + 20));
  const entries: PackEntries = {
    count: n,
    ids,
    starts,
    end,
    types,
    depths,
    baseOf: (i) => (kinds[i] >= OFS_DELTA ? ids.subarray(bases[i] * 20, bases[i] * 20 + 20) : undefined),
  };
  // What the pool and the walk hold goes now: `entries` lives on while the pack is stored, and with it everything this
  // call's closures share: the pool's free buffers (up to 2 × `max`), the objects kept and held for deltas (up to
  // `keep`), the window.
  pool.drain();
  kept.clear();
  holding.clear();
  window = undefined;
  return { idx, entries };
}
