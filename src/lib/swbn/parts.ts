// Sending a bundle over 32 MB to the cloud in parts (cloud/worker.ts, "A bundle over 32 MB"; docs/backend.md,
// "Bundles in parts"): its first bytes start the upload, each part goes up on its own, and the parts' etags end it.
// The sender never holds the bundle whole: `read` answers one part at a time, from a file or by range from a URL.
// The same in Node (scripts/app-store.mjs) and the shell (src/lib/cloud.ts).
import { HEAD_READ, MAX_HEAD } from "./range.ts";

/** One request to the store's parts route, with this query: answers its JSON, or throws an error with the answer's `code`. */
export type PartsSend = (method: "POST" | "PUT", query: string, body: Uint8Array | string) => Promise<any>;

/** Parts sent at once. */
const AT_ONCE = 4;

/** Uploads the `size` bytes `read` answers ([start, end)) and resolves with the store's answer to the finished upload. */
export async function uploadParts<T>(send: PartsSend, read: (start: number, end: number) => Promise<Uint8Array>, size: number): Promise<T> {
  // The integrity block, whole: more of the bundle's start until the store can read it.
  let begun: { hash: string; upload?: string; partBytes: number };
  for (let want = Math.min(HEAD_READ, size); ; want = Math.min(want * 4, size, MAX_HEAD)) {
    try {
      begun = await send("POST", `size=${size}`, await read(0, want));
      break;
    } catch (e) {
      if ((e as { code?: string }).code !== "short-head" || want >= Math.min(size, MAX_HEAD)) throw e;
    }
  }
  const { hash, upload, partBytes } = begun;
  // No upload: the store holds this bundle already, and ending the upload only lists it.
  const query = `hash=${hash}${upload ? `&upload=${encodeURIComponent(upload)}` : ""}`;
  const etags: string[] = [];
  const count = upload ? Math.ceil(size / partBytes) : 0;
  for (let i = 0; i < count; i += AT_ONCE) {
    const batch = Array.from({ length: Math.min(AT_ONCE, count - i) }, (_, j) => i + j);
    etags.push(...(await Promise.all(batch.map(async (n) => (await send("PUT", `${query}&part=${n + 1}`, await read(n * partBytes, Math.min(size, (n + 1) * partBytes)))).etag as string))));
  }
  return send("POST", query, JSON.stringify(etags));
}
