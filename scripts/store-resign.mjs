#!/usr/bin/env node
// Signs the App Store's current builds again so they carry the signed file list (AUI-745): each catalog app's newest
// build in its feed (public/apps/<app>/), and the catalog's bundle when it is that build's copy. Only the integrity
// block changes (appos resign): the .wbn inside, its hash, version and build stay, so feeds, cloud copies and
// installed apps all still name the same build. Its host then serves it by range: the store opens it without a
// download. New builds carry the list already (appos publish signs with it).
//
//   pnpm store:resign [<app> …]
//
// Each app is signed with the key its publish script uses (appos resign refuses any other): a file in
// ~/.config/appos/keys/, or for Board the nomOS secret APPOS_BOARD_KEY, read as board's apps/board/scripts/publish.mjs
// reads it (from the environment under `nomos secret run`, else `nomos secret get`), kept in memory and handed to the
// signer on its stdin. An app whose key isn't on this machine is skipped, with why. Commit and push; CI deploys it.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";

const repo = resolve(import.meta.dirname, "..");
const KEYS = join(homedir(), ".config/appos/keys");
/** Apps whose publish script names another key than appos-<app>.pem (docs-publish.mjs, riff-publish.mjs; Draw's). */
const KEY_OF = { docs: "simonfarshid-docs.pem", draw: "simonfarshid-draw.pem", riff: "riff.pem" };
/** Apps whose key is a nomOS secret, not a file (board's apps/board/scripts/publish.mjs: its did:web key). */
const SECRET_OF = { board: "APPOS_BOARD_KEY" };

// Every secret key leaves the environment before any child process starts (nomos, each app's signer), so only the
// signer of its own app gets it, on its stdin (board's apps/board/scripts/publish.mjs does the same).
const fromEnv = {};
for (const secret of Object.values(SECRET_OF)) {
  fromEnv[secret] = process.env[secret];
  delete process.env[secret];
}

/** A nomOS secret's PEM, in memory only and never printed; undefined, with why, when it can't be read here. */
function secretKey(name) {
  let pem = fromEnv[name];
  if (pem === undefined) {
    try {
      pem = execFileSync("nomos", ["secret", "get", name, "--reveal", "--reason", "Sign an App Store build again with its file list (appOS scripts/store-resign.mjs)"], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "inherit"],
      });
    } catch (e) {
      return { why: e.code === "ENOENT" ? "there is no nomos CLI here" : `nomos secret get exited ${e.status}` };
    }
  }
  if (!/-----BEGIN PRIVATE KEY-----/.test(pem)) return { why: "it isn't a PEM private key" };
  return { pem: pem.endsWith("\n") ? pem : `${pem}\n` };
}

const only = process.argv.slice(2);
const catalog = JSON.parse(readFileSync(join(repo, "public/apps/catalog.json"), "utf8")).apps;
/** Each app's secret key, read once, before the first app is signed: { pem } or { why } it can't be read here. */
const secretKeys = {};
for (const [name, secret] of Object.entries(SECRET_OF)) {
  if (catalog.some((a) => a.bundle.split("/")[0] === name) && (!only.length || only.includes(name))) secretKeys[name] = secretKey(secret);
}
let failed = false;
for (const app of catalog) {
  const name = app.bundle.split("/")[0];
  if (only.length && !only.includes(name)) continue;
  const secret = SECRET_OF[name];
  const key = secret ? "/dev/stdin" : join(KEYS, KEY_OF[name] ?? `appos-${name}.pem`);
  if (!secret && !existsSync(key)) {
    console.log(`${name}: no key here (${key}); skipped.`);
    continue;
  }
  const feedFile = join(repo, "public/apps", app.feed);
  const versions = JSON.parse(readFileSync(feedFile, "utf8")).versions ?? [];
  const newest = [...versions].sort((a, b) => (b.build ?? 0) - (a.build ?? 0))[0];
  if (!newest || /^[a-z]+:|^\//i.test(newest.src)) {
    console.log(`${name}: its newest build isn't a file in its feed folder; skipped.`);
    continue;
  }
  const build = join(dirname(feedFile), newest.src);
  const alias = join(repo, "public/apps", app.bundle);
  const same = existsSync(alias) && alias !== build && readFileSync(alias).equals(readFileSync(build));
  let pem;
  if (secret) {
    const got = secretKeys[name];
    if (!got.pem) {
      console.log(`${name}: skipped. Its key is the nomOS secret ${secret}, and ${got.why}.`);
      continue;
    }
    pem = got.pem;
  }
  try {
    for (const file of same ? [build, alias] : [build]) {
      execFileSync(process.execPath, [join(repo, "scripts/appos.mjs"), "resign", file, "--key", key], {
        cwd: repo,
        input: pem,
        stdio: [pem === undefined ? "inherit" : "pipe", "inherit", "inherit"],
      });
    }
  } catch {
    failed = true;
    console.error(`${name}: not signed again.`);
  }
}
process.exit(failed ? 1 : 0);
