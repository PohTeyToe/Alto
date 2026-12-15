// node --experimental-transform-types --test apps/tracelake/backend/test/*.test.ts
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { constants, zstdCompressSync } from "node:zlib";
import { decompress } from "fzstd";
import { Refusal, Store, type Blobs } from "../src/store.ts";

const MACHINE = "alice-mbp";
const AGENT = "claude-code";
const PATH = "-Users-alice-proj/0b6f3c52-8d0e-4c1a-9f7e-2a4b6c8d0e1f.jsonl";
const alice = { user: "did:plc:alice", owner: false };
const bob = { user: "did:plc:bob", owner: false };
const owner = { user: "did:plc:owner", owner: true };

const sqlOver = (db: DatabaseSync) => (query: string, ...bindings: unknown[]) => db.prepare(query).all(...(bindings as never[])) as Record<string, unknown>[];

/** env.appos.blobs as the store uses it: each blob its parts, in memory. */
function memoryBlobs(): Blobs & { bytes(key: string): Uint8Array } {
  const all = new Map<string, Uint8Array[]>();
  const stat = (parts: Uint8Array[]) => ({ size: parts.reduce((n, p) => n + p.length, 0), parts: parts.length });
  return {
    async put(key, bytes, options) {
      const parts = options?.append ? [...(all.get(key) ?? []), bytes] : [bytes];
      all.set(key, parts);
      return stat(parts);
    },
    head: (key) => (all.has(key) ? stat(all.get(key)!) : null),
    async get() {
      return null;
    },
    async delete(key) {
      return all.delete(key);
    },
    bytes(key) {
      return decompress(Buffer.concat(all.get(key) ?? []));
    },
  };
}

const frame = (text: string) => new Uint8Array(zstdCompressSync(Buffer.from(text), { params: { [constants.ZSTD_c_contentSizeFlag]: 1 } }));
const keyOf = (machine: string, agent: string, path: string) => `f${createHash("sha256").update(`${machine}\n${agent}\n${path}`).digest("hex").slice(0, 40)}`;
const at = (offset: number) => ({ machine: MACHINE, agent: AGENT, path: PATH, offset });
const notYours = (e: unknown) => e instanceof Refusal && e.code === "not-yours" && e.status === 403;

const ALICE = '{"type":"user","message":{"role":"user","content":"hi"}}\n';
const BOB = '{"type":"user","message":{"role":"user","content":"made up"}}\n';

test("another editor can't replace or extend a session someone else imported", async () => {
  const store = new Store(sqlOver(new DatabaseSync(":memory:")));
  const blobs = memoryBlobs();
  assert.deepEqual(await store.append(blobs, at(0), frame(ALICE), alice), { size: ALICE.length });

  await assert.rejects(store.append(blobs, at(0), frame(BOB), bob), notYours);
  await assert.rejects(store.append(blobs, at(ALICE.length), frame(BOB), bob), notYours);

  assert.equal(new TextDecoder().decode(blobs.bytes(keyOf(MACHINE, AGENT, PATH))), ALICE);
  assert.equal(store.held(MACHINE)[0]!.size, ALICE.length);
});

test("the importer extends and replaces their own file; the file's owner may replace it and it stays theirs", async () => {
  const store = new Store(sqlOver(new DatabaseSync(":memory:")));
  const blobs = memoryBlobs();
  await store.append(blobs, at(0), frame(ALICE), alice);
  assert.deepEqual(await store.append(blobs, at(ALICE.length), frame(ALICE), alice), { size: 2 * ALICE.length });
  assert.deepEqual(await store.append(blobs, at(0), frame(ALICE), alice), { size: ALICE.length });

  assert.deepEqual(await store.append(blobs, at(0), frame(BOB), owner), { size: BOB.length });
  assert.deepEqual(await store.append(blobs, at(0), frame(ALICE), alice), { size: ALICE.length });
  await assert.rejects(store.append(blobs, at(0), frame(BOB), bob), notYours);
});

test("a file imported before importers were kept goes to the next one who imports it", async () => {
  const db = new DatabaseSync(":memory:");
  // The files table as Tracelake made it before it kept importers.
  db.exec(`CREATE TABLE files (
    key TEXT PRIMARY KEY, machine TEXT NOT NULL, agent TEXT NOT NULL, path TEXT NOT NULL, session TEXT NOT NULL, role TEXT NOT NULL,
    size INTEGER NOT NULL, stored INTEGER NOT NULL, frames INTEGER NOT NULL, tail BLOB NOT NULL, tail_hash TEXT NOT NULL,
    summary TEXT, carry BLOB, skip INTEGER NOT NULL DEFAULT 0, updated INTEGER NOT NULL,
    UNIQUE (machine, agent, path))`);
  db.prepare(`INSERT INTO files (key, machine, agent, path, session, role, size, stored, frames, tail, tail_hash, updated) VALUES (?, ?, ?, ?, ?, 'main', 0, 0, 0, ?, '', 0)`).run(
    keyOf(MACHINE, AGENT, PATH), MACHINE, AGENT, PATH, PATH.split("/")[1]!.slice(0, -6), new Uint8Array(),
  );
  const store = new Store(sqlOver(db));
  const blobs = memoryBlobs();

  assert.deepEqual(await store.append(blobs, at(0), frame(ALICE), alice), { size: ALICE.length });
  await assert.rejects(store.append(blobs, at(0), frame(BOB), bob), notYours);
});

test("another editor can't add files under someone else's machine, into their session or a new one", async () => {
  const store = new Store(sqlOver(new DatabaseSync(":memory:")));
  const blobs = memoryBlobs();
  const session = PATH.split("/")[1]!.slice(0, -6);
  const under = (path: string, offset = 0) => ({ machine: MACHINE, agent: AGENT, path, offset });
  await store.append(blobs, at(0), frame(ALICE), alice);

  // Another project folder, the same session: it would fold into Alice's.
  await assert.rejects(store.append(blobs, under(`-Users-bob-x/${session}.jsonl`), frame(BOB), bob), notYours);
  await assert.rejects(store.append(blobs, under(`-Users-bob-x/${session}/subagents/agent-x.jsonl`), frame(BOB), bob), notYours);
  // A new session shown as alice-mbp's.
  await assert.rejects(store.append(blobs, under("-Users-bob-x/11111111-2222-4333-8444-555555555555.jsonl"), frame(BOB), bob), notYours);
  assert.deepEqual(store.held(MACHINE).map((f) => f.path), [PATH]);
  assert.deepEqual(store.sessions().map((s) => [s.machine, s.session, s.files]), [[MACHINE, session, 1]]);
  assert.deepEqual(store.parts(MACHINE, AGENT, session).map((p) => p.path), [PATH]);

  // Under a machine of his own, Bob imports what he likes.
  assert.deepEqual(await store.append(blobs, { ...under(PATH), machine: "bob-mbp" }, frame(BOB), bob), { size: BOB.length });
  // Bob's machine is his: Alice can't add under it either.
  await assert.rejects(store.append(blobs, { ...under(PATH), machine: "bob-mbp" }, frame(ALICE), alice), notYours);
});

test("a machine's importer and the file's owner add new files under it", async () => {
  const store = new Store(sqlOver(new DatabaseSync(":memory:")));
  const blobs = memoryBlobs();
  const session = PATH.split("/")[1]!.slice(0, -6);
  const under = (path: string) => ({ machine: MACHINE, agent: AGENT, path, offset: 0 });
  await store.append(blobs, at(0), frame(ALICE), alice);

  assert.deepEqual(await store.append(blobs, under(`${PATH.split("/")[0]}/${session}/subagents/agent-a.jsonl`), frame(ALICE), alice), { size: ALICE.length });
  assert.deepEqual(await store.append(blobs, under("-Users-alice-proj/11111111-2222-4333-8444-555555555555.jsonl"), frame(ALICE), alice), { size: ALICE.length });
  assert.deepEqual(await store.append(blobs, under(`${PATH.split("/")[0]}/${session}/subagents/agent-o.jsonl`), frame(BOB), owner), { size: BOB.length });
  assert.equal(store.parts(MACHINE, AGENT, session).length, 3);
  // The owner's import doesn't take the machine from Alice.
  assert.deepEqual(await store.append(blobs, under("-Users-alice-proj/22222222-2222-4333-8444-555555555555.jsonl"), frame(ALICE), alice), { size: ALICE.length });
  await assert.rejects(store.append(blobs, under("-Users-alice-proj/33333333-2222-4333-8444-555555555555.jsonl"), frame(BOB), bob), notYours);
});

test("a machine from before machines were kept goes to who imported its files", async () => {
  const db = new DatabaseSync(":memory:");
  new Store(sqlOver(db));
  // Rows as the per-file importer kept them: two of Alice's under alice-mbp, one Bob added beside them.
  const row = (machine: string, path: string, importer: string) =>
    db.prepare(`INSERT INTO files (key, machine, agent, path, session, role, size, stored, frames, tail, tail_hash, updated, importer) VALUES (?, ?, ?, ?, ?, 'main', 0, 0, 0, ?, '', 0, ?)`).run(
      keyOf(machine, AGENT, path), machine, AGENT, path, path.split("/")[1]!.slice(0, -6), new Uint8Array(), importer,
    );
  row(MACHINE, PATH, alice.user);
  row(MACHINE, "-Users-alice-proj/11111111-2222-4333-8444-555555555555.jsonl", alice.user);
  row(MACHINE, "-Users-bob-x/22222222-2222-4333-8444-555555555555.jsonl", bob.user);
  const store = new Store(sqlOver(db));
  const blobs = memoryBlobs();

  await assert.rejects(store.append(blobs, { machine: MACHINE, agent: AGENT, path: "-Users-bob-x/33333333-2222-4333-8444-555555555555.jsonl", offset: 0 }, frame(BOB), bob), notYours);
  assert.deepEqual(await store.append(blobs, at(0), frame(ALICE), alice), { size: ALICE.length });
  assert.deepEqual(await store.append(blobs, { machine: MACHINE, agent: AGENT, path: "-Users-alice-proj/44444444-2222-4333-8444-555555555555.jsonl", offset: 0 }, frame(ALICE), alice), { size: ALICE.length });
});

// A log's unfinished last line waits in its row for the next frame (store.ts MAX_CARRY). The row is in the file's
// SQLite, which the blobs' room doesn't count, so a frame of a few bytes keeps at most a line's worth there.
const CARRY = 256 * 1024;
const carryOf = (db: DatabaseSync) => Number(db.prepare(`SELECT length(carry) AS n FROM files`).get()?.n ?? 0);

test("a tiny frame of a long unfinished line keeps at most a line's worth", async () => {
  const db = new DatabaseSync(":memory:");
  const store = new Store(sqlOver(db));
  const tiny = frame("a".repeat(1024 * 1024));
  assert.ok(tiny.length < 1024, `${tiny.length} bytes`);
  assert.deepEqual(await store.append(memoryBlobs(), at(0), tiny, alice), { size: 1024 * 1024 });
  assert.ok(carryOf(db) <= CARRY, `${carryOf(db)} bytes kept`);
});

test("an unfinished line carried across frames stays under the bound", async () => {
  const db = new DatabaseSync(":memory:");
  const store = new Store(sqlOver(db));
  const blobs = memoryBlobs();
  const part = "b".repeat(64 * 1024);
  for (let i = 0; i < 12; i++) {
    await store.append(blobs, at(i * part.length), frame(part), alice);
    assert.ok(carryOf(db) <= CARRY, `${carryOf(db)} bytes kept after frame ${i + 1}`);
  }
  assert.equal(store.held(MACHINE)[0]!.size, 12 * part.length);
});

test("a line under the bound split across frames is still summarized", async () => {
  const store = new Store(sqlOver(new DatabaseSync(":memory:")));
  const blobs = memoryBlobs();
  const message = { id: "msg_1", model: "claude-opus-5-5", usage: { input_tokens: 3, output_tokens: 7 }, content: [{ type: "text", text: "x".repeat(200 * 1024) }] };
  const line = `${JSON.stringify({ type: "assistant", timestamp: "2026-12-14T10:00:00.000Z", message })}\n`;
  const cut = 150 * 1024;
  await store.append(blobs, at(0), frame(line.slice(0, cut)), alice);
  await store.append(blobs, at(cut), frame(line.slice(cut)), alice);
  const [s] = store.sessions();
  assert.equal(s?.output, 7);
  assert.equal(s?.model, "claude-opus-5-5");
});
