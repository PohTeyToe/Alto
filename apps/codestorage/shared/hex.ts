// Fast hex encoding and decoding for 20-byte git object ids and raw byte slices.

const HEX = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, "0"));
const NIBBLE = new Uint8Array(128);
for (let i = 0; i < 16; i++) NIBBLE["0123456789abcdef".charCodeAt(i)] = i;
for (let i = 0; i < 6; i++) NIBBLE["ABCDEF".charCodeAt(i)] = 10 + i;

/** `len` bytes of `b` from `at` as lowercase hex (default: one 20-byte id). */
export function hexOf(b: Uint8Array, at = 0, len = 20): string {
  const end = Math.min(b.byteLength, at + len);
  let s = "";
  for (let i = at; i < end; i++) s += HEX[b[i]!];
  return s;
}

/** A 40-character hex id as its 20 bytes, written into `out` at `at`. */
export function bytesOf(hex: string, out = new Uint8Array(20), at = 0): Uint8Array {
  for (let i = 0; i < 20; i++) out[at + i] = (NIBBLE[hex.charCodeAt(2 * i)]! << 4) | NIBBLE[hex.charCodeAt(2 * i + 1)]!;
  return out;
}
