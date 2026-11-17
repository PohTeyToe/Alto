#!/usr/bin/env node
// Publishes a build of the Markdown app (apps/markdown) to its public feed,
// public/apps/markdown/, which the dashboard Worker serves at
// https://appos.assistant-ui.workers.dev/apps/markdown/updates.json. The DID
// document next to it (did.json) makes the app
// did:web:appos.assistant-ui.workers.dev:apps:markdown and lists that feed,
// so /a/<DID>/… links find the app on devices that don't have it.
//
//   pnpm markdown:publish            the next build, version 0.0.<build>
//
// Signed with ~/.config/appos/keys/appos-markdown.pem (also the nomOS secret
// APPOS_MARKDOWN_KEY), or --key <file>. Commit and push; CI deploys it.
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

const repo = resolve(import.meta.dirname, "..");
const app = join(repo, "apps/markdown");
const FEED_DIR = join(repo, "public/apps/markdown");

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const key = resolve(flag("--key") ?? join(homedir(), ".config/appos/keys/appos-markdown.pem"));
const out = resolve(flag("--out") ?? FEED_DIR);
if (!existsSync(key)) {
  console.error(`markdown:publish: no key at ${key} (the nomOS secret APPOS_MARKDOWN_KEY holds it).`);
  process.exit(1);
}

function highestBuild() {
  const file = join(out, "updates.json");
  if (!existsSync(file)) return 0;
  return (JSON.parse(readFileSync(file, "utf8")).versions ?? []).reduce((m, v) => (Number.isInteger(v?.build) && v.build > m ? v.build : m), 0);
}

const build = highestBuild() + 1;
const version = `0.0.${build}`;
const env = { ...process.env, INIT_CWD: repo, APPOS_MARKDOWN_VERSION: version, APPOS_MARKDOWN_BUILD: String(build) };
const node = (a) => execFileSync(process.execPath, a, { cwd: repo, env, stdio: ["ignore", "inherit", "inherit"] });
node([join(repo, "node_modules/vite/bin/vite.js"), "build", "--config", join(app, "vite.config.ts"), "--logLevel", "warn"]);
node([join(repo, "scripts/appos.mjs"), "publish", app, "--key", key, "--out", out, "--feed", "updates.json", "--no-build"]);
// A stable name for install links.
copyFileSync(join(out, `markdown-${version}-${build}.swbn`), join(out, "markdown.swbn"));
console.log(`\nMarkdown ${version} → ${out}\nInstall: https://appos.assistant-ui.workers.dev/?install=/apps/markdown/markdown.swbn`);
