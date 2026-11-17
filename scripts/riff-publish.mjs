#!/usr/bin/env node
// Publishes a dev build of Riff (apps/riff) to the local feed. Nothing public:
// the feed is ~/.appos/docs-feed/riff, which `pnpm docs:serve` (the Mac
// mini's feed server on 127.0.0.1:10061, tailnet :10061) serves at
// https://mac-mini.taile68139.ts.net:10061/riff/updates.json.
//
//   pnpm riff:publish            the next build, version 0.0.<build>
//   pnpm riff:publish --watch    republishes on every change in apps/riff
//
// Signed with ~/.config/appos/keys/riff.pem (its did:key is the app's DID,
// in apps/riff/manifest.json), or --key <file>.
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, readFileSync, watch } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

const repo = resolve(import.meta.dirname, "..");
const app = join(repo, "apps/riff");
const FEED_DIR = join(homedir(), ".appos/docs-feed/riff");
const FEED_URL = "https://mac-mini.taile68139.ts.net:10061/riff/updates.json";

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const key = resolve(flag("--key") ?? join(homedir(), ".config/appos/keys/riff.pem"));
const out = resolve(flag("--out") ?? FEED_DIR);
if (!existsSync(key)) {
  console.error(`riff:publish: no key at ${key}. Make one with: pnpm appos keygen ${key}`);
  process.exit(1);
}

function highestBuild() {
  const file = join(out, "updates.json");
  if (!existsSync(file)) return 0;
  return (JSON.parse(readFileSync(file, "utf8")).versions ?? []).reduce((m, v) => (Number.isInteger(v?.build) && v.build > m ? v.build : m), 0);
}

function publishOnce() {
  const build = highestBuild() + 1;
  const version = `0.0.${build}`;
  const env = { ...process.env, INIT_CWD: repo, RIFF_VERSION: version, RIFF_BUILD: String(build), RIFF_UPDATE: FEED_URL };
  const node = (a) => execFileSync(process.execPath, a, { cwd: repo, env, stdio: ["ignore", "inherit", "inherit"] });
  node([join(app, "node_modules/vite/bin/vite.js"), "build", "--config", join(app, "vite.config.ts"), "--logLevel", "warn"]);
  node([join(repo, "scripts/appos.mjs"), "publish", app, "--key", key, "--out", out, "--feed", "updates.json", "--no-build"]);
  // A stable name for install links and dropping on appOS.
  copyFileSync(join(out, `riff-${version}-${build}.swbn`), join(out, "riff.swbn"));
  console.log(`\nRiff ${version} → ${out}\nInstall: https://appos.assistant-ui.workers.dev/?install=${FEED_URL.replace("updates.json", "riff.swbn")}`);
}

publishOnce();
if (args.includes("--watch")) {
  let timer;
  watch(app, { recursive: true }, (_e, file) => {
    if (!file || file.startsWith("dist") || file.startsWith("node_modules")) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      try {
        publishOnce();
      } catch (e) {
        console.error(String(e));
      }
    }, 400);
  });
}
