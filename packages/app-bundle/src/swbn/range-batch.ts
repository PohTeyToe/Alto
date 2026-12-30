import { equal, sha256 } from "./digest.ts";
import type { FileEntry, RangeHead } from "./range-head.ts";
import { BundleRangeError, KeptSource, type RangeSource } from "./range-source.ts";

/**
 * Files of a bundle in one request (AUI-913), from a host that answers it: the store's
 * /api/cloud/bundles/<DID>/<hash>/files?at=<offset>,<offset>,…, which a Worker answers compressed. The files' bytes,
 * in the order asked, back to back; the offsets are the files' in the bundle's signed list. Trusted no more than a
 * range read: each file is checked against the list before it is used.
 */
export type BatchRead = (entries: FileEntry[]) => Promise<Uint8Array[]>;

/** Most files in one batch request, and most bytes. */
export const BATCH_FILES = 256;
export const BATCH_BYTES = 16 * 1024 * 1024;
/** Files closer than this in the bundle are read in one range, gap and all. */
const PREFETCH_GAP = 64 * 1024;
/** A stalled batch yields to individual range reads. */
const BATCH_MS = 60_000;

/** A BatchRead from the batch URL of a bundle (`url`, then ?at=), in requests of BATCH_FILES and BATCH_BYTES at most. */
export function batchRead(url: string, fetcher: typeof fetch = (input, init) => fetch(input, init)): BatchRead {
  return async (entries) => {
    const groups: FileEntry[][] = [];
    let bytes = Infinity;
    for (const e of entries) {
      if (e.length > BATCH_BYTES) throw new BundleRangeError(`${e.path} is too big for one request.`, "fetch");
      if (bytes + e.length > BATCH_BYTES || groups.at(-1)!.length >= BATCH_FILES) {
        groups.push([]);
        bytes = 0;
      }
      groups.at(-1)!.push(e);
      bytes += e.length;
    }
    const out = await Promise.all(
      groups.map(async (group) => {
        const res = await fetcher(`${url}?at=${group.map((e) => e.offset).join(",")}`, { credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(BATCH_MS) });
        if (!res.ok) throw new BundleRangeError(`${url} answered ${res.status}.`, "fetch");
        const body = new Uint8Array(await res.arrayBuffer());
        let at = 0;
        const files = group.map((e) => body.subarray(at, (at += e.length)));
        if (at !== body.length) throw new BundleRangeError(`${url} answered ${body.length} bytes, not ${at}.`, "fetch");
        return files;
      }),
    );
    return out.flat();
  };
}

/**
 * The host's side of BatchRead: the files at `at` (offsets, as asked) of the bundle `source` holds, each checked
 * against its signed list, read in as few ranges as their places allow. Undefined when `at` names no file of it, more
 * than BATCH_FILES or more than BATCH_BYTES.
 */
export async function batchFiles(source: RangeSource, head: RangeHead, at: string): Promise<Uint8Array | undefined> {
  const byOffset = new Map([...head.list.files.values()].map((e) => [e.offset, e]));
  const parts = at.split(",");
  if (!at || parts.length > BATCH_FILES) return undefined;
  const entries: FileEntry[] = [];
  let total = 0;
  for (const p of parts) {
    const e = /^\d{1,15}$/.test(p) ? byOffset.get(Number(p)) : undefined;
    if (!e) return undefined;
    entries.push(e);
    total += e.length;
  }
  if (total > BATCH_BYTES) return undefined;
  const kept = new KeptSource(source);
  const base = head.base;
  const sorted = [...new Set(entries)].sort((a, b) => a.offset - b.offset);
  const spans: FileEntry[][] = [];
  for (const e of sorted) {
    const last = spans.at(-1)?.at(-1);
    if (last && e.offset - (last.offset + last.length) <= PREFETCH_GAP) spans.at(-1)!.push(e);
    else spans.push([e]);
  }
  await Promise.all(spans.map((s) => kept.read(base + s[0]!.offset, base + Math.max(...s.map((e) => e.offset + e.length)))));
  const out = new Uint8Array(total);
  let o = 0;
  for (const e of entries) {
    const body = await kept.read(base + e.offset, base + e.offset + e.length);
    if (body.length !== e.length || !equal(await sha256(body), e.sha256)) throw new BundleRangeError(`${e.path} does not match the bundle's signed file list.`, "mismatch");
    out.set(body, o);
    o += e.length;
  }
  return out;
}
