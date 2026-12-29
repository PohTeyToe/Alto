/**
 * BLAKE3 (github.com/BLAKE3-team/BLAKE3-specs), its plain hash, the first 32 bytes: what Cloudflare's tools name a static
 * asset by (upload.mjs). Node has none, and the deploy takes no package for it.
 */
const IV = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
const [CHUNK_START, CHUNK_END, PARENT, ROOT] = [1, 2, 4, 8];
/** Which message word each of a round's 16 places takes: the spec's permutation, applied round after round. */
const ORDER = [[...Array(16).keys()]];
for (let r = 1; r < 7; r++) ORDER.push([2, 6, 3, 10, 7, 0, 4, 13, 1, 11, 12, 5, 9, 14, 15, 8].map((i) => ORDER[r - 1][i]));

const v = new Uint32Array(16);
function g(a, b, c, d, x, y) {
  v[a] = v[a] + v[b] + x;
  v[d] = ((v[d] ^ v[a]) >>> 16) | ((v[d] ^ v[a]) << 16);
  v[c] = v[c] + v[d];
  v[b] = ((v[b] ^ v[c]) >>> 12) | ((v[b] ^ v[c]) << 20);
  v[a] = v[a] + v[b] + y;
  v[d] = ((v[d] ^ v[a]) >>> 8) | ((v[d] ^ v[a]) << 24);
  v[c] = v[c] + v[d];
  v[b] = ((v[b] ^ v[c]) >>> 7) | ((v[b] ^ v[c]) << 25);
}
/** The compression function: the next chaining value of `cv` over the block `m` (16 words), into `out` (8 words). */
function compress(cv, m, counter, length, flags, out) {
  v.set(cv);
  v.set(IV.slice(0, 4), 8);
  v[12] = counter;
  v[13] = Math.floor(counter / 2 ** 32);
  v[14] = length;
  v[15] = flags;
  for (const s of ORDER) {
    g(0, 4, 8, 12, m[s[0]], m[s[1]]);
    g(1, 5, 9, 13, m[s[2]], m[s[3]]);
    g(2, 6, 10, 14, m[s[4]], m[s[5]]);
    g(3, 7, 11, 15, m[s[6]], m[s[7]]);
    g(0, 5, 10, 15, m[s[8]], m[s[9]]);
    g(1, 6, 11, 12, m[s[10]], m[s[11]]);
    g(2, 7, 8, 13, m[s[12]], m[s[13]]);
    g(3, 4, 9, 14, m[s[14]], m[s[15]]);
  }
  for (let i = 0; i < 8; i++) out[i] = v[i] ^ v[i + 8];
}

/** The hash of `data` (a Buffer), as hex. */
export function blake3(data) {
  const block = new Uint32Array(16);
  const bytes = new Uint8Array(block.buffer);
  const chunks = Math.max(1, Math.ceil(data.length / 1024));
  /** The chaining values of the subtrees done so far, largest first. */
  const stack = [];
  let cv = new Uint32Array(8);
  for (let chunk = 0; chunk < chunks; chunk++) {
    const from = chunk * 1024;
    const size = Math.min(1024, data.length - from);
    const blocks = Math.max(1, Math.ceil(size / 64));
    cv = new Uint32Array(IV);
    for (let b = 0; b < blocks; b++) {
      const length = Math.min(64, size - b * 64);
      bytes.fill(0);
      bytes.set(data.subarray(from + b * 64, from + b * 64 + length));
      const last = b === blocks - 1;
      // The whole input in one chunk: its last block is the root.
      const flags = (b === 0 ? CHUNK_START : 0) | (last ? CHUNK_END : 0) | (last && chunks === 1 ? ROOT : 0);
      compress(cv, block, chunk, length, flags, cv);
    }
    if (chunk === chunks - 1) break;
    // A chunk that completes a subtree as large as the one before it is joined with it, and so on up.
    for (let done = chunk + 1; (done & 1) === 0; done /= 2) cv = parent(stack.pop(), cv, 0);
    stack.push(cv);
  }
  while (stack.length) cv = parent(stack.pop(), cv, stack.length ? 0 : ROOT);
  return Buffer.from(cv.buffer).toString("hex");

  function parent(left, right, root) {
    block.set(left);
    block.set(right, 8);
    const out = new Uint32Array(8);
    compress(IV, block, 0, 64, PARENT | root, out);
    return out;
  }
}
