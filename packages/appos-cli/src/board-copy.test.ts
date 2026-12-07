// The Board module is a copy of the Board CLI (scripts/sync-board.mjs): each copied file is as `pnpm sync:board` wrote
// it, at the commit board.json names, and nothing here is an older copy left behind. A change goes in the Board, then
// comes here with the sync; an edit here fails this. Whether the copy is the Board's newest, the Board's CI says.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";
import { CLI_DIR } from "./update.js";

const manifest = JSON.parse(readFileSync(join(CLI_DIR, "board.json"), "utf8")) as { commit: string; files: Record<string, string> };

test("every file of the Board module is the Board's, as pnpm sync:board copied it", () => {
  assert.match(manifest.commit, /^[0-9a-f]{40}$/);
  for (const [place, sha256] of Object.entries(manifest.files)) {
    const text = readFileSync(join(CLI_DIR, place), "utf8");
    assert.ok(text.split("\n", 1)[0]!.includes(`A copy of assistant-ui/board packages/cli/`) && text.split("\n", 1)[0]!.includes(` at ${manifest.commit}: `), `${place} names the commit board.json does`);
    assert.equal(createHash("sha256").update(text).digest("hex"), sha256, `${place} was changed here: change it in the Board (packages/cli), then pnpm sync:board`);
  }
});

test("no file here says it is a copy of the Board's but those board.json names", () => {
  const copies: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(ts|md)$/.test(entry.name) && readFileSync(full, "utf8").split("\n", 1)[0]!.includes("A copy of assistant-ui/board packages/cli/")) copies.push(relative(CLI_DIR, full));
    }
  };
  walk(join(CLI_DIR, "src"));
  walk(join(CLI_DIR, "docs"));
  assert.deepEqual(copies.sort(), Object.keys(manifest.files).sort());
});
