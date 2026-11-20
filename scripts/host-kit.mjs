#!/usr/bin/env node
// pnpm host:kit [--out <dir>]: builds the appOS host kit (host/kit.ts) into
// dist-host/appos-host-kit.js with its types (appos-host-kit.d.ts). With
// --out, also copies both into <dir> as kit.js and kit.d.ts, headed with the
// commit they came from (how nomOS vendors it).
import { execFileSync } from "node:child_process";
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
execFileSync(process.execPath, [join(root, "node_modules/vite/bin/vite.js"), "build", "-c", "host/vite.config.ts", "--logLevel", "warn"], {
  cwd: root,
  stdio: "inherit",
});
const js = join(root, "dist-host", "appos-host-kit.js");
const dts = join(root, "dist-host", "appos-host-kit.d.ts");
copyFileSync(join(root, "host", "appos-host-kit.d.ts"), dts);
console.log(`host-kit: ${js}`);

const at = process.argv.indexOf("--out");
if (at > 0) {
  const out = resolve(process.argv[at + 1] ?? "");
  let commit = "unknown";
  try {
    commit = execFileSync("git", ["-C", root, "rev-parse", "--short=10", "HEAD"], { encoding: "utf8" }).trim();
    if (execFileSync("git", ["-C", root, "status", "--porcelain", "--untracked-files=no"], { encoding: "utf8" }).trim()) commit += "-dirty";
  } catch {
    /* not a checkout */
  }
  const head = `// Generated: the appOS host kit (appos host/kit.ts at ${commit}, \`pnpm host:kit --out\`). Don't edit.\n`;
  writeFileSync(join(out, "kit.js"), head + readFileSync(js, "utf8"));
  writeFileSync(join(out, "kit.d.ts"), head + readFileSync(dts, "utf8"));
  console.log(`host-kit: copied to ${out}`);
}
