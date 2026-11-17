// File links: a document that travels in its link,
// <appOS>/a/<DID>/<name>#d=<data>. The data is the Markdown, deflated and
// base64url-encoded; the name is a hash of the text, so one text is one
// file on the device that opens it, and a changed text is a new file.

function toBase64url(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64url(text: string): Uint8Array {
  const bin = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Blob([bytes as BlobPart]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

export async function encodeDoc(text: string): Promise<string> {
  return toBase64url(await pipe(new TextEncoder().encode(text), new CompressionStream("deflate-raw")));
}

/** At most 1 MB of Markdown out of a link. */
export async function decodeDoc(data: string): Promise<string> {
  const bytes = await pipe(fromBase64url(data), new DecompressionStream("deflate-raw"));
  if (bytes.length > 1024 * 1024) throw new Error("This document is too large.");
  return new TextDecoder().decode(bytes);
}

export async function linkName(text: string): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return toBase64url(hash).slice(0, 16);
}

/** The appOS this frame runs in (its parent), for links back into it. */
function shellOrigin(): string {
  try {
    const a = location.ancestorOrigins?.[0];
    if (a) return a;
  } catch {
    /* not supported */
  }
  try {
    if (document.referrer) return new URL(document.referrer).origin;
  } catch {
    /* no referrer */
  }
  return "https://appos.assistant-ui.workers.dev";
}

export async function fileLink(did: string, text: string): Promise<string> {
  return `${shellOrigin()}/a/${encodeURIComponent(did)}/${await linkName(text)}#d=${await encodeDoc(text)}`;
}
