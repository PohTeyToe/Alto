#!/usr/bin/env node
// Deploys appOS's dashboard Workers (WORKERS below, the envs of wrangler.dashboard.jsonc; now only appos), side by side.
//   node scripts/deploy-dashboard.mjs                 builds, then wrangler deploy of each (pnpm deploy:dashboard)
//   node scripts/deploy-dashboard.mjs upload <dir>    builds, then uploads each as a new version, not live, its id in <dir>
//     ... upload <dir> --cli <cli dir>                  the same on a dist/ built already: copies the CLI's release
//                                                       (appos-cli.tgz and .json, from site.mjs) into it instead
//   node scripts/deploy-dashboard.mjs promote <dir>   puts the versions upload wrote in <dir> live
// The Deploy workflow builds while the CLI packs, uploads with --cli while cloud and sandbox deploy, and promotes once
// both have, since the dashboard calls them. A version upload doesn't apply workers_dev or routes: a change to those
// goes out with a plain deploy.
// Each version's message is APPOS_DEPLOY_SHA when set (docs/deploy.md, "Watching production").
import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

/** wrangler.dashboard.jsonc's envs ("" is its top level), each one Worker: appos (app-os is a redirect, redirect/app-os/). */
const WORKERS = [{ env: "", name: "appos" }];

const [mode = "deploy", dirArg, cliFlag, cliDir] = process.argv.slice(2);
if (!["deploy", "upload", "promote"].includes(mode) || (mode !== "deploy" && !dirArg) || (cliFlag && (mode !== "upload" || cliFlag !== "--cli" || !cliDir))) {
  console.error("Usage: node scripts/deploy-dashboard.mjs [upload <dir> [--cli <cli dir>] | promote <dir>]");
  process.exit(2);
}
const dir = dirArg && resolve(dirArg);
const sha = process.env.APPOS_DEPLOY_SHA;
const message = sha ? ["--message", sha] : [];
const versionFile = (w) => join(dir, `${w.name}.json`);

const wrangler = (w, args, env = {}) =>
  new Promise((done) => {
    spawn("wrangler", [...args, "-c", "wrangler.dashboard.jsonc", `--env=${w.env}`], { stdio: "inherit", env: { ...process.env, ...env } })
      .on("error", (e) => (console.error(`${w.name}: ${e.message}`), done(false)))
      .on("exit", (code) => {
        if (code !== 0) console.error(`${w.name}: wrangler ${args[0]} ${args[1] ?? ""} failed (exit ${code})`);
        done(code === 0);
      });
  });

/** The version id `wrangler versions upload` wrote to its output file. */
function versionOf(w) {
  for (const line of readFileSync(versionFile(w), "utf8").split("\n")) {
    if (!line.trim()) continue;
    const entry = JSON.parse(line);
    if (entry.type === "version-upload" && entry.version_id) return entry.version_id;
  }
  throw new Error(`${w.name}: no version id in ${versionFile(w)}`);
}

if (cliDir) {
  for (const f of ["appos-cli.tgz", "appos-cli.json"]) copyFileSync(join(cliDir, f), join("dist", f));
} else if (mode !== "promote") {
  const build = spawnSync("pnpm", ["dashboard:build"], { stdio: "inherit" });
  if (build.status !== 0) process.exit(build.status ?? 1);
}
// Every Worker's version first, so a missing one promotes none.
let ids = [];
if (mode === "promote") {
  try {
    ids = WORKERS.map(versionOf);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
if (dir) mkdirSync(dir, { recursive: true });
const results = await Promise.all(
  WORKERS.map((w, i) => {
    if (mode === "deploy") return wrangler(w, ["deploy", ...message]);
    if (mode === "upload") return wrangler(w, ["versions", "upload", ...message], { WRANGLER_OUTPUT_FILE_PATH: versionFile(w) });
    return wrangler(w, ["versions", "deploy", `${ids[i]}@100`, "-y", ...message]);
  }),
);
if (results.includes(false)) process.exit(1);
