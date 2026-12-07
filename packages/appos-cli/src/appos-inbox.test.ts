// --re on any command (appos.ts takeRe). The agent inbox itself (agent-inbox.ts: what waits, --re and dismissals
// closing items, the Stop hold) runs against a board in the Board's own tests of the appOS CLI's ways
// (assistant-ui/board packages/cli/src/appos-edition.test.ts), where its engine is.
import assert from "node:assert/strict";
import { test } from "node:test";
import { takeRe } from "./appos.js";

test("--re comes out of any command, and only takes an item's id", () => {
  assert.deepEqual(takeRe(["board", "reply", "SF-1", "hi", "--re", "words:m_1"]), { argv: ["board", "reply", "SF-1", "hi"], re: "words:m_1" });
  assert.deepEqual(takeRe(["--re=turn:SF-1:abc", "board", "note", "SF-1", "x"]), { argv: ["board", "note", "SF-1", "x"], re: "turn:SF-1:abc" });
  assert.deepEqual(takeRe(["board", "tasks"]), { argv: ["board", "tasks"] });
  assert.throws(() => takeRe(["board", "tasks", "--re"]), /--re takes an item's id/);
  assert.throws(() => takeRe(["board", "tasks", "--re", "rm -rf"]), /--re takes an item's id/);
});
