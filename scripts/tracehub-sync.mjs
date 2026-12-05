#!/usr/bin/env node
// Copies what the TraceHub app (apps/tracehub) runs of TraceHub itself (assistant-ui/tracehub) into
// apps/tracehub/upstream, at one commit of TraceHub's main, each file with the commit in its first line: the trace
// format and its parser (src/protocol), the redaction (src/redact/redact.ts), the Worker's trace storage
// (tracehub/src/storage), its pages (tracehub/src/web) and their fonts. The app host stores, redacts and shows traces with
// TraceHub's own code, so a page reads as it does on tracehub.aui.dev. Change them in TraceHub, then run this.
//
//   pnpm tracehub:sync [<TraceHub commit>]     (TRACEHUB_REPO: a TraceHub checkout, default ~/code/tracehub)
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";

export const FILES = [
  "src/protocol/context.ts",
  "src/protocol/harness.ts",
  "src/protocol/pages.ts",
  "src/protocol/sessionRef.ts",
  "src/protocol/trace.ts",
  "src/protocol/trailers.ts",
  "src/redact/redact.ts",
  "tracehub/src/storage/bucket.ts",
  "tracehub/src/storage/keys.ts",
  "tracehub/src/storage/traces.ts",
  "tracehub/src/web/html.ts",
  "tracehub/src/web/markdown.ts",
  "tracehub/src/web/marks.ts",
  "tracehub/src/web/render.ts",
  "tracehub/src/web/styles.ts",
  "tracehub/src/web/views.tsx",
];
/** As they are: the pages' fonts, and TraceHub's icon, which is the app's. */
export const ASSETS = ["tracehub/public/fonts/public-sans.woff2", "tracehub/public/fonts/jetbrains-mono.woff2", "tracehub/public/icon.svg"];

const repo = process.env.TRACEHUB_REPO ?? join(homedir(), "code/tracehub");
const git = (...args) => execFileSync("git", ["-C", repo, ...args], { encoding: "buffer", maxBuffer: 64 << 20 });
if (!process.argv[2]) git("fetch", "-q", "origin", "main");
const commit = git("rev-parse", "--verify", `${process.argv[2] ?? "origin/main"}^{commit}`).toString().trim();
const out = resolve(import.meta.dirname, "../apps/tracehub/upstream");

rmSync(out, { recursive: true, force: true });
for (const file of FILES) {
  const text = git("show", `${commit}:${file}`).toString();
  const to = join(out, file);
  mkdirSync(dirname(to), { recursive: true });
  writeFileSync(to, `// A copy of assistant-ui/tracehub ${file} at ${commit}: change it there, then pnpm tracehub:sync.\n${text}`);
}
for (const file of ASSETS) {
  const to = join(out, file);
  mkdirSync(dirname(to), { recursive: true });
  writeFileSync(to, git("show", `${commit}:${file}`));
}
console.log(`TraceHub's protocol, redaction, storage and pages copied from ${commit.slice(0, 12)}`);
