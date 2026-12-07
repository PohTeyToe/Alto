// Blob storage's shared rules (cloud/blobs.ts) over an index in SQLite and two object stores: memory, and plain
// files (the store of a host that keeps its data on its own disk).
import { mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { BLOB_LIMITS, BlobError, Blobs, memoryBlobObjects, type BlobExec, type BlobObjects } from "../../cloud/blobs";
import { fileBlobObjects } from "../../host/file-blobs";

function sqlite(): BlobExec {
  const db = new DatabaseSync(":memory:");
  return (sql, ...params) => {
    const st = db.prepare(sql);
    if (/^\s*SELECT/i.test(sql)) return st.all(...params) as Record<string, unknown>[];
    st.run(...params);
    return [];
  };
}
const bytes = (n: number, fill: number) => new Uint8Array(n).fill(fill);
async function read(b: Blobs, key: string) {
  const info = b.head(key);
  if (!info) return null;
  const parts: number[] = [];
  for (let n = 0; n < info.parts; n++) parts.push(...(await b.part(key, n))!);
  return new Uint8Array(parts);
}

for (const [name, make] of [
  ["memory", () => memoryBlobObjects() as BlobObjects],
  ["files", () => fileBlobObjects(mkdtempSync(join(tmpdir(), "appos-blobs-")))],
] as const) {
  describe(`blobs over ${name}`, () => {
    it("writes parts in order, reads them back, replaces and deletes", async () => {
      const b = new Blobs({ exec: sqlite(), objects: make(), now: () => 1000 });
      expect(await b.put("att_1", bytes(3, 1), { type: "text/plain" })).toEqual({ key: "att_1", size: 3, type: "text/plain", parts: 1, at: 1000 });
      expect(await b.put("att_1", bytes(2, 2), { append: true })).toMatchObject({ size: 5, parts: 2, type: "text/plain" });
      expect(await read(b, "att_1")).toEqual(new Uint8Array([1, 1, 1, 2, 2]));
      expect(await b.part("att_1", 2)).toBeNull();
      expect(await b.part("nope", 0)).toBeNull();
      // Without append: a new blob under the same key; its old second part is gone.
      expect(await b.put("att_1", bytes(1, 7))).toMatchObject({ size: 1, parts: 1 });
      expect(await read(b, "att_1")).toEqual(new Uint8Array([7]));
      expect(b.list().map((x) => x.key)).toEqual(["att_1"]);
      expect(await b.delete("att_1")).toBe(true);
      expect(await b.delete("att_1")).toBe(false);
      expect(b.head("att_1")).toBeNull();
    });

    it("refuses bad keys, big parts, big blobs and an append to nothing; clear removes everything", async () => {
      const objects = make();
      const b = new Blobs({ exec: sqlite(), objects });
      for (const key of ["", "../x", "a/b", "a b", ".hidden", "x".repeat(129)]) await expect(b.put(key, bytes(1, 1))).rejects.toMatchObject({ code: "bad-key" });
      await expect(b.put("k", bytes(BLOB_LIMITS.partBytes + 1, 1))).rejects.toMatchObject({ code: "too-big" });
      await expect(b.put("k", bytes(1, 1), { append: true })).rejects.toBeInstanceOf(BlobError);
      // A blob is at most 1 GB, the most one file on a message may be: its 1,024 parts go to a store that keeps none.
      expect(BLOB_LIMITS.blobBytes).toBe(1024 ** 3);
      const big = new Blobs({ exec: sqlite(), objects: { put: async () => {}, get: async () => null, delete: async () => {} } });
      const part = bytes(BLOB_LIMITS.partBytes, 1);
      await big.put("k", part);
      for (let i = 1; i < BLOB_LIMITS.blobBytes / BLOB_LIMITS.partBytes; i++) await big.put("k", part, { append: true });
      await expect(big.put("k", bytes(1, 1), { append: true })).rejects.toMatchObject({ code: "too-big", message: "A blob is at most 1 GB." });
      expect(big.head("k")?.size).toBe(BLOB_LIMITS.blobBytes);
      // An odd type is not kept.
      expect((await b.put("t", bytes(1, 1), { type: "<script>" })).type).toBe("application/octet-stream");
      await b.clear();
      expect(b.list()).toEqual([]);
      expect(await objects.get("k/0")).toBeNull();
    });
  });
}

describe("room", () => {
  // A small base stands for the 1 GB every LiveWorker has, so filling it takes a few parts.
  const base = 4 * BLOB_LIMITS.partBytes;
  const part = bytes(BLOB_LIMITS.partBytes, 1);

  it("is 1 GB and 10,000 blobs on a host that gives none, and asking for more says host-limit", () => {
    const b = new Blobs({ exec: sqlite(), objects: memoryBlobObjects() });
    expect(b.room()).toEqual({ bytes: 1024 ** 3, blobs: 10_000, most: 1024 ** 3 });
    expect(() => b.setRoom(2 * 1024 ** 3)).toThrow(expect.objectContaining({ code: "host-limit", message: "This host gives a file at most 1 GB for its files." }));
    // Asking for what it has already is no change.
    expect(b.setRoom(1024 ** 3)).toEqual(b.room());
  });

  it("grows to the owner's grant, within what the host gives, with as many more blobs; a smaller host keeps the grant within its own", async () => {
    const exec = sqlite();
    const b = new Blobs({ exec, objects: memoryBlobObjects(), base, most: 5 * base });
    expect(b.room()).toEqual({ bytes: base, blobs: 10_000, most: 5 * base });
    for (let i = 0; i < 4; i++) await b.put(`k${i}`, part);
    await expect(b.put("k4", part)).rejects.toMatchObject({ code: "full" });
    expect(b.setRoom(2 * base)).toEqual({ bytes: 2 * base, blobs: 20_000, most: 5 * base });
    await b.put("k4", part);
    expect(() => b.setRoom(5 * base + 1)).toThrow(expect.objectContaining({ code: "host-limit" }));
    // The grant lives in the host's SQLite beside the index: the next Blobs over it reads it.
    expect(new Blobs({ exec, objects: memoryBlobObjects(), base, most: 5 * base }).room().bytes).toBe(2 * base);
    // A host that now gives less caps it there, and gives it back when it gives more again.
    expect(new Blobs({ exec, objects: memoryBlobObjects(), base, most: base + 1 }).room().bytes).toBe(base + 1);
    expect(new Blobs({ exec, objects: memoryBlobObjects(), base }).room().bytes).toBe(base);
    expect(new Blobs({ exec, objects: memoryBlobObjects(), base, most: 5 * base }).room().bytes).toBe(2 * base);
  });

  it("taken back, deletes nothing: what is over stays readable, puts fail full until the app deletes enough", async () => {
    const b = new Blobs({ exec: sqlite(), objects: memoryBlobObjects(), base, most: 5 * base });
    b.setRoom(3 * base);
    for (let i = 0; i < 6; i++) await b.put(`k${i}`, part);
    expect(b.setRoom(0)).toMatchObject({ bytes: base });
    expect(b.list()).toHaveLength(6);
    expect(await b.part("k5", 0)).toEqual(part);
    await expect(b.put("k6", bytes(1, 1))).rejects.toMatchObject({ code: "full" });
    await expect(b.put("k0", bytes(1, 1), { append: true })).rejects.toMatchObject({ code: "full" });
    for (let i = 0; i < 3; i++) await b.delete(`k${i}`);
    // Three parts left in room for four.
    expect(await b.put("k6", part)).toMatchObject({ size: part.byteLength });
    // Deleted for good: the grant goes with the blobs.
    b.setRoom(2 * base);
    await b.clear();
    expect(b.room().bytes).toBe(base);
  });
});

describe("file blob objects", () => {
  it("keeps each part as a file in the LiveWorker's folder and never leaves it", async () => {
    const dir = mkdtempSync(join(tmpdir(), "appos-blobs-"));
    const o = fileBlobObjects(dir);
    await o.put("att_1/0", bytes(4, 5));
    expect(readdirSync(join(dir, "att_1"))).toEqual(["0"]);
    expect(await o.get("att_1/0")).toEqual(bytes(4, 5));
    expect(await o.get("att_1/1")).toBeNull();
    await expect(o.put("../escape/0", bytes(1, 1))).rejects.toThrow(/inside its folder/);
    await o.delete(["att_1/0", "att_1/9"]);
    expect(await o.get("att_1/0")).toBeNull();
  });
});
