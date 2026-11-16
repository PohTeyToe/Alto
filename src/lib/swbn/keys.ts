// Public keys as appOS writes them: "ed25519:<base64url>" or
// "ecdsa-p256:<base64url>" (33-byte compressed point). Publishers may write
// standard base64 too; everything is normalized to unpadded base64url.

export type KeyType = "ed25519" | "ecdsa-p256";

export interface PublicKey {
  type: KeyType;
  raw: Uint8Array;
}

const RAW_LENGTH: Record<KeyType, number> = { ed25519: 32, "ecdsa-p256": 33 };

const BASE32 = "abcdefghijklmnopqrstuvwxyz234567";

/** RFC 4648 base32, lowercase, no padding. */
export function base32(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const b of bytes) {
    value = ((value << 8) | b) & 0xffff;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
  return out;
}

export function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Decodes base64 or base64url, padded or not. Throws on anything else. */
export function fromBase64(text: string): Uint8Array {
  const clean = text.trim();
  if (!/^[A-Za-z0-9+/_-]*={0,2}$/.test(clean)) throw new Error("not base64");
  const std = clean.replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, "");
  if (std.length % 4 === 1) throw new Error("not base64");
  const binary = atob(std + "=".repeat((4 - (std.length % 4)) % 4));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

export function formatKey(key: PublicKey): string {
  return `${key.type}:${toBase64Url(key.raw)}`;
}

/** Parses "ed25519:<base64>" (or "ecdsa-p256:…"). Returns undefined if invalid. */
export function parseKey(text: unknown): PublicKey | undefined {
  if (typeof text !== "string") return undefined;
  const m = /^(ed25519|ecdsa-p256):(.+)$/i.exec(text.trim());
  if (!m) return undefined;
  const type = m[1].toLowerCase() as KeyType;
  let raw: Uint8Array;
  try {
    raw = fromBase64(m[2]);
  } catch {
    return undefined;
  }
  if (raw.length !== RAW_LENGTH[type]) return undefined;
  if (type === "ecdsa-p256" && raw[0] !== 2 && raw[0] !== 3) return undefined;
  return { type, raw };
}

/** The canonical text form of a key string, or undefined if invalid. */
export function normalizeKey(text: unknown): string | undefined {
  const key = parseKey(text);
  return key && formatKey(key);
}

export async function sha256(bytes: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as BufferSource));
}

/** Base32 characters of a key hash used in `k-` and `dev-` labels (160 bits). */
export const KEY_HASH_CHARS = 32;

/** The key's id: base32 of SHA-256 of the raw public key, truncated. */
export async function keyHash(raw: Uint8Array): Promise<string> {
  return base32(await sha256(raw)).slice(0, KEY_HASH_CHARS);
}
