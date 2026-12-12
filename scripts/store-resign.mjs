#!/usr/bin/env node
// Signs the App Store's current builds again so they carry the signed file list (AUI-745): each catalog app's newest
// build in its feed (public/apps/<app>/), and the catalog's bundle when it is that build's copy. Only the integrity
// block changes (appos resign): the .wbn inside, its hash, version and build stay, so feeds, cloud copies and
// installed apps all still name the same build. Its host then serves it by range: the store opens it without a
// download. New builds carry the list already (appos publish signs with it).
//
//   pnpm store:resign [<app> …]
//
// Each app is signed with the key its publish script uses (appos resign refuses any other), a file in
// ~/.config/appos/keys/. An app whose key isn't on this machine, or with no builds committed here (Board ships by
// upload), is skipped, with why. Commit and push; CI deploys it.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";

const repo = resolve(import.meta.dirname, "..");
const KEYS = join(homedir(), ".config/appos/keys");
/** Apps whose publish script names another key than appos-<app>.pem (docs-publish.mjs, riff-publish.mjs; Draw's). */
const KEY_OF = { docs: "simonfarshid-docs.pem", draw: "simonfarshid-draw.pem", riff: "riff.pem" };
const only = process.argv.slice(2);
const catalog = JSON.parse(readFileSync(join(repo, "public/apps/catalog.json"), "utf8")).apps;
let failed = false;
for (const app of catalog) {
  const name = app.bundle.split("/")[0];
  if (only.length && !only.includes(name)) continue;
  const key = join(KEYS, KEY_OF[name] ?? `appos-${name}.pem`);
  if (!existsSync(key)) {
    console.log(`${name}: no key here (${key}); skipped.`);
    continue;
  }
  const feedFile = join(repo, "public/apps", app.feed);
  const versions = existsSync(feedFile) ? (JSON.parse(readFileSync(feedFile, "utf8")).versions ?? []) : [];
  const newest = [...versions].sort((a, b) => (b.build ?? 0) - (a.build ?? 0))[0];
  if (!newest || /^[a-z]+:|^\//i.test(newest.src)) {
    console.log(`${name}: its newest build isn't a file in its feed folder; skipped.`);
    continue;
  }
  const build = join(dirname(feedFile), newest.src);
  const alias = join(repo, "public/apps", app.bundle);
  const same = existsSync(alias) && alias !== build && readFileSync(alias).equals(readFileSync(build));
  try {
    for (const file of same ? [build, alias] : [build]) {
      execFileSync(process.execPath, [join(repo, "scripts/appos.mjs"), "resign", file, "--key", key], { cwd: repo, stdio: "inherit" });
    }
  } catch {
    failed = true;
    console.error(`${name}: not signed again.`);
  }
}
process.exit(failed ? 1 : 0);
