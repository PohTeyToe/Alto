#!/usr/bin/env node
// Runs the CLI's tests (dist/**/*.test.js, built by `pnpm test` first): appos's own, and that the Board module is the
// Board's copy (board-copy.test.ts). The Board module's own tests run in the Board (packages/cli), against its engine.
//   node scripts/test.mjs [<file filter>]
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const dist = join(resolve(dirname(fileURLToPath(import.meta.url)), ".."), "dist");
const filter = process.argv[2];

const tests = [];
const walk = (dir) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path);
    else if (entry.name.endsWith(".test.js") && (!filter || path.includes(filter))) tests.push(path);
  }
};
walk(dist);

const result = spawnSync(process.execPath, ["--test", "--test-timeout=60000", ...tests], { stdio: "inherit" });
process.exit(result.status ?? 1);
