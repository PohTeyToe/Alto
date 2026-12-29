#!/usr/bin/env node
// Puts the dashboard that was live before the live one back up, on both its Workers, over Cloudflare's API: for when a
// deploy broke alto-os.com. By hand; no deploy does it. Cloud and sandbox stay as they are. Run again, it goes one
// version further back. The next push deploys main again, so take the bad commit back there (git revert) before that.
//   nomos secret run ALTO_DEPLOY_CLOUDFLARE_TOKEN:CLOUDFLARE_API_TOKEN -- node scripts/back.mjs        says what it would do
//   nomos secret run ALTO_DEPLOY_CLOUDFLARE_TOKEN:CLOUDFLARE_API_TOKEN -- node scripts/back.mjs --go   does it
import { readFileSync } from "node:fs";
import { readJsonc } from "./deploy/jsonc.mjs";
import { promote } from "./deploy/promote.mjs";

const CONFIGS = ["workers/dashboard/wrangler.jsonc", "workers/dashboard/wrangler.alto.jsonc"];
const go = process.argv[2] === "--go";
const token = process.env.CLOUDFLARE_API_TOKEN;
const stop = (why) => {
  console.error(`back: ${why}. Nothing changed.`);
  process.exit(1);
};
if (!token || (process.argv.length > 2 && !go)) stop("run it as its first lines say");

const runner = await fetch("http://127.0.0.1:47870/", { signal: AbortSignal.timeout(3_000) }).then((r) => r.json(), () => undefined);
if (runner?.running) stop(`${runner.running.sha.slice(0, 8)} is being deployed and would go live over it: wait for its end`);

/** Worker `config`'s live dashboard and the newest one before it that was live: { id, sha, time } each. */
async function versions(config) {
  const { name, account_id } = readJsonc(readFileSync(config, "utf8"), config);
  const api = async (path) => {
    const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${process.env.CLOUDFLARE_ACCOUNT_ID ?? account_id}/workers/scripts/${name}/${path}`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000) });
    const body = await res.json();
    if (!body.success) throw new Error(`${name} ${path}: ${res.status} ${JSON.stringify(body.errors)}`);
    return body.result;
  };
  let live;
  for (const { versions } of (await api("deployments")).deployments) {
    if (versions.length !== 1) continue;
    const id = versions[0].version_id;
    if (id === live?.id) continue;
    // Its commit and that commit's time (scripts/deploy-dashboard.mjs).
    const { annotations = {} } = await api(`versions/${id}`);
    const version = { id, sha: annotations["workers/message"], time: Number(annotations["workers/tag"]) || 0 };
    if (!live) live = version;
    // By its commit's time: what was live just before can be a newer one, gone back from.
    else if (version.time && version.time < live.time) return { live, before: version };
  }
  throw new Error(`${name}: no older version among its last deployments`);
}

const each = await Promise.all(CONFIGS.map(versions)).catch((e) => stop(e.message));
if (new Set(each.map((v) => v.before.sha)).size !== 1) stop(`the two Workers were on different commits before (${each.map((v) => v.before.sha?.slice(0, 8)).join(" and ")})`);
const [{ live, before }] = each;
console.log(`Live: ${live.sha?.slice(0, 8)}, from ${new Date(live.time * 1000).toISOString()}. Before it: ${before.sha.slice(0, 8)}, from ${new Date(before.time * 1000).toISOString()}.`);
if (!go) console.log("Nothing changed. With --go it puts that one live.");
else {
  await Promise.all(CONFIGS.map((config, i) => promote(config, each[i].before.id, { token, settings: false, message: `back from ${live.sha?.slice(0, 8)}, by hand` })));
  console.log(`${before.sha.slice(0, 8)} is live; within a minute everywhere. The next push deploys main again: take the bad commit back there first.`);
}
