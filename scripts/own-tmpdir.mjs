#!/usr/bin/env node
// Runs a test command with a TMPDIR of its own, which must be empty when it ends: whatever a test left there fails
// the run, by name ("left in TMPDIR: appos-git-abc123"), and is removed. Tests that left a folder per run filled this
// Mac's TMPDIR with a million entries, and each readdir of it took seconds (AUI-781). A folder of its own, not a count
// of the shared TMPDIR before and after: other runs write there at the same time. Its name is short: tests put
// sockets under it, and macOS caps a socket's path at 104 bytes.
//   node scripts/own-tmpdir.mjs <command> [args…]
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * The caches tools keep in TMPDIR under one name, meant to last from run to run: in the run's TMPDIR they are links to
 * the shared TMPDIR's: Node's compile cache (vite and tsc turn it on), Playwright's and jiti's transforms, and
 * wrangler's update check.
 */
const CACHES = ["node-compile-cache", `playwright-transform-cache-${process.geteuid()}`, "jiti", "update-check"];

const [command, ...args] = process.argv.slice(2);
const dir = mkdtempSync(join(tmpdir(), "aot-"));
for (const name of CACHES) {
  mkdirSync(join(tmpdir(), name), { recursive: true });
  symlinkSync(join(tmpdir(), name), join(dir, name));
}
const child = spawn(command, args, { stdio: "inherit", env: { ...process.env, TMPDIR: dir } });
// A run stopped by Ctrl-C, a timeout's SIGTERM or a closed terminal passes the signal on, and its folder goes once the
// tests have stopped.
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => child.kill(signal));
child.on("error", (error) => console.error(error.message));
child.on("close", (code) => {
  // pulse-*: PulseAudio's runtime folder, which the browsers' audio makes in TMPDIR on Linux when XDG_RUNTIME_DIR isn't
  // set (the CI container), not a test's.
  const left = readdirSync(dir)
    .filter((name) => !CACHES.includes(name) && !name.startsWith("pulse-"))
    .sort();
  // Processes the tests started may still be writing in it: the removal retries.
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  if (left.length) console.error(`\n${command} left ${left.length} in its TMPDIR, which a test must remove:\n${left.map((f) => `  left in TMPDIR: ${f}`).join("\n")}`);
  process.exitCode = code === 0 && !left.length ? 0 : code > 0 ? code : 1;
});
