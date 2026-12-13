// The capability keys of shared frames (share/protocol.ts) and live files
// (livefile/protocol.ts): random base64url tokens whose SHA-256 the cloud keeps,
// offered on a WebSocket in a subprotocol. Pure, so the cloud's rooms and the
// shell use one copy.

export function base64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export const randomToken = (n: number) => base64url(crypto.getRandomValues(new Uint8Array(n)));

export async function hashKey(key: string): Promise<string> {
  return base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key))));
}

/** Constant-time string comparison (both are hashes of the same length). */
export function sameHash(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** The key a WebSocket request offers in its subprotocols, after `prefix` (browsers can't set headers on WebSockets). */
export function keyFromProtocols(header: string | null, prefix: string): string | undefined {
  for (const p of (header ?? "").split(",").map((s) => s.trim())) {
    if (p.startsWith(prefix)) return p.slice(prefix.length);
  }
  return undefined;
}
