#!/usr/bin/env node
// The deploy runner's watchdog, on the Mac beside the container, every 2 minutes (launchd; install.sh copies it to
// ~/.appos-deploy-runner). With no workflow behind the runner, a runner that's down posts nothing, so this says so:
// the runner not answering, or main's head not live 5 minutes after the watchdog first saw it (and nothing deploying),
// is a "deploy failed" line in runner.log, which nomOS's error sources turn into an error case. Each problem is said
// once.
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const dir = join(homedir(), ".appos-deploy-runner");
const LOG = join(dir, "logs", "runner.log");
const STATE = join(dir, "watch.json");
const RUNNER = process.env.APPOS_DEPLOY_RUNNER_URL ?? "http://127.0.0.1:47870";
const LATE_MS = 5 * 60_000;

let state = {};
try {
  state = JSON.parse(readFileSync(STATE, "utf8"));
} catch {}
const said = new Set(state.said ?? []);
const say = (key, line) => {
  if (said.has(key)) return;
  said.add(key);
  appendFileSync(LOG, `${new Date().toISOString()} deploy failed: ${line}\n`);
};
const get = async (path) => {
  const res = await fetch(`${RUNNER}${path}`, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return res;
};

try {
  const now = Date.now();
  const runner = await get("/").then((r) => r.json());
  const main = (await get("/main").then((r) => r.text())).trim();
  if (main === runner.deployed || runner.running) state.waiting = undefined;
  else {
    if (state.waiting?.sha !== main) state.waiting = { sha: main, since: now };
    if (now - state.waiting.since > LATE_MS) say(`late ${main}`, `main ${main.slice(0, 8)} isn't live ${Math.round((now - state.waiting.since) / 60_000)} minutes after it was pushed (live: ${runner.deployed?.slice(0, 8) ?? "nothing"}; curl -s localhost:47870)`);
  }
  state.down = undefined;
} catch (e) {
  // Once per outage: said again only after it answered in between.
  state.down ??= Date.now();
  say(`down ${state.down}`, `the deploy runner isn't answering on localhost:47870 (${e.message}): docker ps; sh infra/deploy-runner/install.sh`);
}
state.said = [...said].slice(-50);
writeFileSync(STATE, JSON.stringify(state));
