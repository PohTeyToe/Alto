#!/usr/bin/env node
// Every test file runs: each *.test.* file is picked up by its package's `test` script (`node --test <globs>`), and
// pre-push (scripts/pre-push.sh) runs the tests of what a push to main changed. A test nothing runs protects nothing.
//
//   node scripts/tests.mjs check                 fails on a test file no package's test script picks up
//   node scripts/tests.mjs changed <base> <head>  runs the test scripts' files in the folders <base>..<head> changed
//
// A package is a folder with a package.json that pnpm-workspace.yaml lists, or the root. Its `test` script is
// `node --test` and its globs, relative to it. `changed` runs a test file when a file in its own folder changed (the
// root's tests, which span the repo, by their folder), so a push runs the tests beside what it touched.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, globSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const git = (...args) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8" });

/** The repo's test files, tracked or new. */
const testFiles = () =>
  [...new Set(git("ls-files", "--cached", "--others", "--exclude-standard", "--", "*.test.ts", "*.test.tsx", "*.test.mjs", "*.test.js").split("\n").filter(Boolean))].filter(
    (f) => !f.includes("node_modules/"),
  );

/** Each package's folder (relative, "" for the root) with the globs of its `test` script. */
function packages() {
  const out = [];
  for (const file of ["package.json", ...git("ls-files", "--", "*/package.json").split("\n").filter(Boolean)]) {
    if (file.includes("node_modules/")) continue;
    const script = JSON.parse(readFileSync(join(root, file), "utf8")).scripts?.test;
    if (typeof script !== "string") continue;
    const m = /^node ((?:--[\w-]+(?:=\S+)? )*)--test((?: [^&|;]+)+)$/.exec(script.trim());
    if (!m) throw new Error(`${file}: its test script is \`node [flags] --test <globs>\`, not \`${script}\`.`);
    const words = m[2].trim().split(/\s+/);
    const globs = words.filter((g) => !g.startsWith("--")).map((g) => g.replace(/^['"]|['"]$/g, ""));
    const flags = [...m[1].trim().split(/\s+/).filter(Boolean), ...words.filter((g) => g.startsWith("--"))];
    out.push({ dir: dirname(file) === "." ? "" : dirname(file), globs, flags });
  }
  return out;
}

/** The test files each package's script picks up, relative to the root. */
function pickedUp(pkgs) {
  const byPackage = new Map();
  for (const p of pkgs) {
    const cwd = join(root, p.dir);
    byPackage.set(p, new Set(p.globs.flatMap((g) => globSync(g, { cwd })).map((f) => relative(root, join(cwd, f)))));
  }
  return byPackage;
}

const [cmd, base, head] = process.argv.slice(2);
const pkgs = packages();
const picked = pickedUp(pkgs);
const all = new Set([...picked.values()].flatMap((s) => [...s]));
const missing = testFiles().filter((f) => !all.has(f));
if (missing.length) {
  console.error(`tests: no package's test script runs ${missing.length === 1 ? "this test file" : `these ${missing.length} test files`}: add it to its package's \`test\` script (node --test <globs>), or delete it.`);
  for (const f of missing) console.error(`  ${f}`);
  process.exit(1);
}
if (cmd === "check") process.exit(0);
if (cmd !== "changed" || !base || !head) {
  console.error("Usage: node scripts/tests.mjs check | changed <base> <head>");
  process.exit(2);
}

const changed = new Set(git("diff", "--name-only", `${base}...${head}`).split("\n").filter(Boolean).map((f) => dirname(f)));
let failed = false;
for (const [p, files] of picked) {
  const run = [...files].filter((f) => changed.has(dirname(f)) && existsSync(join(root, f)));
  if (!run.length) continue;
  const r = spawnSync(process.execPath, [...p.flags, "--test", "--test-reporter=dot", ...run.map((f) => relative(join(root, p.dir), join(root, f)))], { cwd: join(root, p.dir), stdio: ["ignore", "ignore", "inherit"] });
  if (r.status !== 0) {
    console.error(`tests: ${p.dir || "the root"}'s tests failed: cd ${p.dir || "."} && node ${p.flags.map((f) => `${f} `).join("")}--test ${run.map((f) => relative(join(root, p.dir), join(root, f))).join(" ")}`);
    failed = true;
  }
}
process.exit(failed ? 1 : 0);
