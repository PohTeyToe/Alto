// node --test workers/dashboard/src/lib/ai-spend.test.ts (deploy's build step runs it)
import assert from "node:assert/strict";
import { test } from "node:test";
import { AI_PRICES, costMicros } from "./ai-spend.ts";

const M = 1_000_000;
const fields = {
  input: { inputTokens: { noCache: M, cacheRead: 0, cacheWrite: 0 }, outputTokens: 0 },
  output: { inputTokens: { noCache: 0, cacheRead: 0, cacheWrite: 0 }, outputTokens: M },
  cacheRead: { inputTokens: { noCache: 0, cacheRead: M, cacheWrite: 0 }, outputTokens: 0 },
  cacheWrite: { inputTokens: { noCache: 0, cacheRead: 0, cacheWrite: M }, outputTokens: 0 },
};

test("an unknown model costs the dearest known rate on every field", () => {
  for (const [field, usage] of Object.entries(fields)) {
    const dearest = Math.max(...Object.keys(AI_PRICES).map((m) => costMicros(m, usage)));
    for (const unknown of ["claude-new-9", "anthropic.claude-opus-4-1-20250805-v1:0", ""]) {
      assert.equal(costMicros(unknown, usage), dearest, `${unknown || "(no id)"} ${field}`);
    }
  }
});

test("cache reads at each model's own rate", () => {
  const read = (m: string) => costMicros(m, fields.cacheRead) / M;
  assert.equal(read("claude-fable-5-2"), 0.2);
  assert.equal(read("claude-fable-5-1-20261101"), 0.25);
  assert.equal(read("claude-opus-5-5"), 0.2);
  assert.equal(read("claude-sonnet-5-5"), 0.1);
  assert.equal(read("claude-opus-4-8"), 0.5);
});
