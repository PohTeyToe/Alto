// node --test workers/cloud/bodies.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { readTextStart } from "./bodies.ts";

const KB = 1024;
const bytes = (s: string) => new TextEncoder().encode(s);

/**
 * An app's answer: `chunk` over and over up to `total` bytes (Infinity: it never ends). Past 1 MB it errors, so a
 * reader that takes the whole answer fails there instead of running on.
 */
function answer(chunk: Uint8Array, total: number) {
  const seen = { sent: 0, cancelled: false };
  const stream = new ReadableStream<Uint8Array>({
    pull(ctrl) {
      if (seen.sent >= total) return ctrl.close();
      if (seen.sent > 1024 * KB) return ctrl.error(new Error("read past the cap"));
      seen.sent += chunk.byteLength;
      ctrl.enqueue(chunk);
    },
    cancel() {
      seen.cancelled = true;
    },
  });
  return { body: new Response(stream).body, seen };
}

function chunks(...parts: Uint8Array[]) {
  const seen = { cancelled: false };
  const stream = new ReadableStream<Uint8Array>({
    pull(ctrl) {
      const next = parts.shift();
      if (next) ctrl.enqueue(next);
      else ctrl.close();
    },
    cancel() {
      seen.cancelled = true;
    },
  });
  return { body: stream, seen };
}

test("an answer that never ends is cut after 8 KB and cancelled", async () => {
  const { body, seen } = answer(bytes("a".repeat(KB)), Infinity);
  assert.equal(await readTextStart(body, 2000), "a".repeat(2000));
  assert.equal(seen.cancelled, true);
  assert.ok(seen.sent <= 16 * KB, `read ${seen.sent} bytes`);
});

test("a 100 MB answer is cut after 8 KB and cancelled", async () => {
  const { body, seen } = answer(bytes("b".repeat(64 * KB)), 100 * 1024 * KB);
  assert.equal(await readTextStart(body, 2000), "b".repeat(2000));
  assert.equal(seen.cancelled, true);
  assert.ok(seen.sent <= 4 * 64 * KB, `read ${seen.sent} bytes`);
});

test("a character a cut splits is left out", async () => {
  // 1 + 4 × 1999 bytes, then 3 of the next emoji's 4 at the 8,000-byte cut.
  const { body } = chunks(bytes("a" + "😀".repeat(3000)));
  assert.equal(await readTextStart(body, 2000), "a" + "😀".repeat(1999));
  // 2,000 characters of 4 bytes each fill the cut exactly; none is cut at the 2,000th.
  assert.equal(await readTextStart(chunks(bytes("😀".repeat(3000))).body, 2000), "😀".repeat(2000));
});

test("a short answer comes back whole, characters across chunks too", async () => {
  const emoji = bytes("😀");
  const { body, seen } = chunks(bytes("ok "), emoji.subarray(0, 2), emoji.subarray(2));
  assert.equal(await readTextStart(body, 2000), "ok 😀");
  assert.equal(seen.cancelled, false);
  assert.equal(await readTextStart(null, 2000), "");
});
