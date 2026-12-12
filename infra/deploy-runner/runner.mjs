#!/usr/bin/env node
// appOS's deploy runner (README.md): deploys main on every push, from one warm machine.
//
// A push reaches it from the relay Worker (relay/worker.ts) over a WebSocket, or as a GitHub webhook POSTed straight
// to /github; either way its signature is checked here. A push marks main dirty: when no deploy is running one starts,
// and pushes during a deploy are one more after it, of the newest main. A poll of main every minute (and each
// reconnect to the relay) catches a push whose event was lost.
//
// A deploy is the Deploy workflow's (.github/workflows/deploy.yml) on a warm checkout: fetch main, install only when a
// lockfile or package.json moved, pack the CLI and build the dashboard and sandbox side by side, sign the CLI, then
// deploy cloud and sandbox (each only when its bundle differs from the live one: scripts/deploy-worker.mjs) while the
// dashboard's new version uploads, and put that version live once both have.
//
// Every git, install, build and deploy runs as the node user (uid 1000); this process runs as root only to read the
// secrets, which stay root's alone in /run/secrets, and hands each step only the one it needs, as the workflow does:
//   deploy_key             read-only SSH deploy key of assistant-ui/appOS
//   webhook_secret         the GitHub webhook's secret (the relay's too)
//   cloudflare_api_token   deploys appos, appos-cloud and appos-sandbox
//   appos_cli_release_key  signs the CLI's release (only the sign step has it)
//
// Each run is a line of logs/runs.jsonl (its phases' times) and a line of logs/runner.log; its whole output is
// logs/runs/<sha>.log. A failed deploy's line says "deploy failed", which nomOS's error sources read from the Mac.
// GET / is the runner's state and last runs; POST /kick checks main now.
import { spawn } from "node:child_process";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { appendFileSync, chownSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";

const DATA = process.env.DATA_DIR ?? "/data";
const LOGS = process.env.LOG_DIR ?? "/logs";
const SECRETS = process.env.SECRETS_DIR ?? "/run/secrets";
const REPO = process.env.REPO_URL ?? "git@github.com:assistant-ui/appOS.git";
const BRANCH = process.env.BRANCH ?? "main";
const RELAY = process.env.RELAY_URL; // wss://…/runner
const PORT = Number(process.env.PORT ?? 8787);
const ACCOUNT = process.env.CLOUDFLARE_ACCOUNT_ID ?? "5c52327048f352f85fb041947c406ab4";
const UID = Number(process.env.BUILD_UID ?? 1000);
const GID = Number(process.env.BUILD_GID ?? 1000);
const POLL_MS = 60_000;

const MIRROR = join(DATA, "mirror.git"); // root's: the only place that holds the deploy key's fetches
const TREE = join(DATA, "appos"); // node's: the warm checkout and its node_modules
const STORE = join(DATA, "pnpm-store");
const WORK = join(DATA, "work"); // node's: a run's CLI release and dashboard version file
const STATE_FILE = join(DATA, "state.json");
const SSH_KEY = join(DATA, "ssh", "deploy_key");

const secret = (name) => {
  try {
    return readFileSync(join(SECRETS, name), "utf8").trim();
  } catch {
    return undefined;
  }
};
const webhookSecret = secret("webhook_secret");

const readState = () => {
  try {
    return JSON.parse(readFileSync(STATE_FILE, "utf8"));
  } catch {
    return {};
  }
};
const saveState = (s) => {
  writeFileSync(`${STATE_FILE}.tmp`, JSON.stringify(s, null, 2));
  renameSync(`${STATE_FILE}.tmp`, STATE_FILE);
};
let state = readState();

const log = (line) => {
  const text = `${new Date().toISOString()} ${line}`;
  console.log(text);
  try {
    appendFileSync(join(LOGS, "runner.log"), `${text}\n`);
  } catch {}
};

/** Runs a command, its output appended to `out` (a run's log); resolves with its exit code. */
function run(cmd, args, { cwd = TREE, env = {}, asRoot = false, out, quiet = false } = {}) {
  return new Promise((done) => {
    const child = spawn(cmd, args, {
      cwd,
      env: {
        PATH: process.env.PATH,
        LANG: "C.UTF-8",
        WRANGLER_SEND_METRICS: "false",
        CI: "1",
        ...(asRoot
          ? { HOME: "/root" }
          : // pnpm's metadata cache beside its store.
            { HOME: "/home/node", XDG_CACHE_HOME: join(DATA, "cache") }),
        ...env,
      },
      ...(asRoot ? {} : { uid: UID, gid: GID }),
      stdio: ["ignore", "pipe", "pipe"],
    });
    let text = "";
    const take = (d) => {
      text += d;
      if (out && !quiet) appendFileSync(out, d);
    };
    child.stdout.on("data", take);
    child.stderr.on("data", take);
    child.on("error", (e) => done({ code: 127, text: e.message }));
    child.on("close", (code) => done({ code: code ?? 1, text }));
  });
}
const must = async (label, ...a) => {
  const r = await run(...a);
  if (r.code !== 0) throw new Error(`${label} failed (exit ${r.code}): ${r.text.trim().split("\n").slice(-3).join(" | ").slice(0, 300)}`);
  return r.text;
};

// One SSH connection to GitHub kept open (the minute's poll keeps it up): a fetch skips the handshake, ~0.3 s.
const GIT_SSH = `ssh -i ${SSH_KEY} -o IdentitiesOnly=yes -o UserKnownHostsFile=/app/known_hosts -o StrictHostKeyChecking=yes -o ControlMaster=auto -o ControlPath=${join(DATA, "ssh", "github-%C")} -o ControlPersist=5m`;
const rootGit = (args, out) => must(`git ${args[0]}`, "git", ["-C", MIRROR, ...args], { asRoot: true, cwd: DATA, env: { GIT_SSH_COMMAND: GIT_SSH }, out });

function setup() {
  for (const d of [DATA, LOGS, join(LOGS, "runs"), join(DATA, "ssh")]) mkdirSync(d, { recursive: true });
  for (const d of [TREE, STORE, WORK, join(DATA, "cache")]) {
    mkdirSync(d, { recursive: true });
    chownSync(d, UID, GID);
  }
  const key = secret("deploy_key");
  if (!key) throw new Error(`no deploy_key in ${SECRETS}`);
  writeFileSync(SSH_KEY, `${key}\n`, { mode: 0o600 });
  if (!existsSync(join(MIRROR, "HEAD"))) {
    mkdirSync(MIRROR, { recursive: true });
    return run("git", ["init", "-q", "--bare", MIRROR], { asRoot: true, cwd: DATA }).then(() => run("git", ["-C", MIRROR, "remote", "add", "origin", REPO], { asRoot: true, cwd: DATA }));
  }
}

/** main's head on GitHub, without fetching. */
async function remoteHead() {
  const text = await rootGit(["ls-remote", "origin", `refs/heads/${BRANCH}`]);
  const sha = /^([0-9a-f]{40})\s/.exec(text)?.[1];
  if (!sha) throw new Error(`ls-remote said: ${text.trim() || "nothing"}`);
  return sha;
}

// ---- Coalescing: one deploy at a time, at most one more queued, always of the newest main.
let running = false;
let dirty = false;
let pending = []; // what asked since the deploy that's running started
let current;
const recent = [];

function kick(reason) {
  pending.push({ ...reason, at: Date.now() });
  dirty = true;
  if (!running) void loop();
}

async function loop() {
  running = true;
  while (dirty) {
    dirty = false;
    const reasons = pending;
    pending = [];
    try {
      await deploy(reasons);
    } catch (e) {
      log(`deploy failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  running = false;
  current = undefined;
}

/** The lockfile, the workspace file and every package.json, by their blob ids: an install is due when this moves. */
async function installKey() {
  const text = await must("git ls-tree", "git", ["ls-tree", "-r", "HEAD"], { quiet: true });
  const lines = text.split("\n").filter((l) => /\t(pnpm-lock\.yaml|pnpm-workspace\.yaml|\.npmrc|(.*\/)?package\.json)$/.test(l));
  return createHash("sha256").update(`${process.env.PNPM_VERSION ?? ""}\n${lines.join("\n")}`).digest("hex").slice(0, 24);
}

async function deploy(reasons) {
  const t0 = Date.now();
  const times = {};
  let t = t0;
  const lap = (name) => {
    const now = Date.now();
    times[name] = now - t;
    t = now;
  };

  // 1. The newest main: fetched into root's mirror with the deploy key, then into node's checkout from there.
  await rootGit(["fetch", "-q", "--depth=1", "--no-tags", "origin", `+refs/heads/${BRANCH}:refs/heads/${BRANCH}`]);
  const sha = (await rootGit(["rev-parse", BRANCH])).trim();
  if (sha === state.deployed) {
    log(`main ${sha.slice(0, 8)} is deployed already (${reasons.map((r) => r.why).join(", ")})`);
    return;
  }
  // A commit that failed is tried again only when asked (its push, or POST /kick), not on every poll or reconnect.
  if (sha === state.failed && !reasons.some((r) => r.after === sha || r.why === "kick")) return;
  const out = join(LOGS, "runs", `${sha}.log`);
  writeFileSync(out, `${new Date().toISOString()} deploying ${sha} for ${JSON.stringify(reasons)}\n`);
  current = { sha, startedAt: new Date(t0).toISOString(), phase: "fetch" };
  const record = { sha, startedAt: new Date(t0).toISOString(), reasons, times, parts: {} };
  try {
    if (!existsSync(join(TREE, ".git"))) await must("git init", "git", ["init", "-q", TREE], { out });
    await must("git fetch", "git", ["fetch", "-q", "--depth=1", "--no-tags", MIRROR, `+refs/heads/${BRANCH}:refs/remotes/mirror/${BRANCH}`], { out });
    await must("git checkout", "git", ["checkout", "-qf", "--detach", sha], { out });
    // Everything the last run built or left goes; the installed node_modules (and the caches in them) stay.
    await must("git clean", "git", ["clean", "-qffdx", "-e", "node_modules"], { out });
    lap("fetch");

    // 2. Install only when the lockfile or a package.json moved since the last install.
    current.phase = "install";
    const key = await installKey();
    if (key !== state.installed || !existsSync(join(TREE, "node_modules", ".modules.yaml"))) {
      await must("pnpm install", "pnpm", ["install", "--frozen-lockfile", "--ignore-scripts", "--prefer-offline", "--store-dir", STORE], { out });
      state = { ...state, installed: key };
      saveState(state);
      record.installed = true;
    }
    lap("install");

    // 3. Side by side, as the workflow's build step: no secret here. The CLI's release build is its commit's time,
    // which only counts up along main (packages/appos-cli/scripts/site.mjs), whichever of runner and workflow packs it.
    current.phase = "build";
    const build = (await must("git log", "git", ["log", "-1", "--format=%ct"], { quiet: true })).trim();
    const cli = join(WORK, "cli");
    rmSync(WORK, { recursive: true, force: true });
    mkdirSync(WORK, { recursive: true });
    chownSync(WORK, UID, GID);
    const base = { APPOS_DEPLOY_SHA: sha, CLOUDFLARE_ACCOUNT_ID: ACCOUNT };
    await all(out, [
      ["cli pack", "node", ["packages/appos-cli/scripts/site.mjs", cli], { env: { ...base, APPOS_CLI_BUILD: build } }],
      ["dashboard build", "pnpm", ["dashboard:build"], { env: base }],
      ["sandbox build", "pnpm", ["sandbox:build"], { env: base }],
    ]);
    lap("build");

    // 4. The sign step: only it has the release key, and it runs no installed package.
    current.phase = "sign";
    const releaseKey = secret("appos_cli_release_key");
    if (releaseKey) await must("cli sign", "node", ["packages/appos-cli/scripts/site.mjs", "--sign", cli], { env: { ...base, APPOS_CLI_RELEASE_KEY: releaseKey }, out });
    lap("sign");

    // 5. Deploy: cloud and sandbox, and the dashboard's new version uploads meanwhile; it goes live once both have.
    current.phase = "deploy";
    const token = secret("cloudflare_api_token");
    if (!token) throw new Error(`no cloudflare_api_token in ${SECRETS}`);
    const withToken = { ...base, CLOUDFLARE_API_TOKEN: token };
    const versions = join(WORK, "versions");
    record.parts = await all(out, [
      ["cloud", "pnpm", ["cloud:deploy"], { env: withToken }],
      ["sandbox", "pnpm", ["sandbox:upload"], { env: withToken }],
      ["dashboard upload", "pnpm", ["dashboard:upload", versions, "--cli", cli], { env: withToken }],
    ]);
    lap("deploy");
    current.phase = "promote";
    await must("dashboard promote", "pnpm", ["dashboard:promote", versions], { env: withToken, out });
    lap("promote");

    state = { ...state, deployed: sha, failed: undefined };
    saveState(state);
    const liveAt = Date.now();
    // The push of this sha, when its event came: GitHub's pushed_at is whole seconds, so push to live is ±1 s.
    const push = reasons.find((r) => r.after === sha && r.pushedAt);
    Object.assign(record, { ok: true, total: liveAt - t0, liveAt: new Date(liveAt).toISOString(), ...(push && { pushToLive: liveAt - push.pushedAt, eventAfter: push.at - push.pushedAt }) });
    log(`deployed ${sha.slice(0, 8)} in ${secs(record.total)}${push ? ` (push to live ${secs(record.pushToLive)})` : ""}: ${Object.entries(times).map(([k, v]) => `${k} ${secs(v)}`).join(", ")}; ${summarize(record.parts)}`);
  } catch (e) {
    lap(current?.phase ?? "fail");
    Object.assign(record, { ok: false, total: Date.now() - t0, error: e instanceof Error ? e.message : String(e) });
    state = { ...state, failed: sha };
    saveState(state);
    log(`deploy failed: ${sha.slice(0, 8)} at ${current?.phase}: ${record.error} (logs/runs/${sha}.log)`);
  } finally {
    appendFileSync(join(LOGS, "runs.jsonl"), `${JSON.stringify(record)}\n`);
    recent.unshift(record);
    recent.length = Math.min(recent.length, 20);
  }
}

const secs = (ms) => `${(ms / 1000).toFixed(1)}s`;
/** What each deploy did: deployed, or unchanged and skipped (deploy-worker.mjs's own line). */
const summarize = (parts) => Object.entries(parts).map(([k, v]) => `${k} ${v.skipped ? "unchanged" : "deployed"} ${secs(v.ms)}`).join(", ");

/** Runs these side by side, each one's output whole in the run's log as it ends; throws when any failed. */
async function all(out, jobs) {
  const results = {};
  const failed = [];
  await Promise.all(
    jobs.map(async ([label, cmd, args, opts]) => {
      const start = Date.now();
      const r = await run(cmd, args, { ...opts, quiet: true });
      const ms = Date.now() - start;
      appendFileSync(out, `--- ${label}: exit ${r.code} in ${secs(ms)}\n${r.text}\n`);
      results[label] = { ms, skipped: /is unchanged \(/.test(r.text) };
      if (r.code !== 0) failed.push(`${label} (exit ${r.code}): ${r.text.trim().split("\n").slice(-3).join(" | ").slice(0, 300)}`);
    }),
  );
  if (failed.length) throw new Error(failed.join("; "));
  return results;
}

// ---- Events: GitHub's push webhook, straight or through the relay.
function verified(body, signature) {
  if (!webhookSecret || typeof signature !== "string" || !signature.startsWith("sha256=")) return false;
  const want = Buffer.from(`sha256=${createHmac("sha256", webhookSecret).update(body).digest("hex")}`);
  const got = Buffer.from(signature);
  return want.length === got.length && timingSafeEqual(want, got);
}

/** A delivery: kicks a deploy when it's a push to main. */
function onDelivery({ event, delivery, signature, body }, via) {
  if (!verified(body, signature)) {
    log(`refused a delivery via ${via} (${delivery ?? "no id"}): bad signature`);
    return 401;
  }
  if (event !== "push") return 204;
  const push = JSON.parse(body);
  if (push.ref !== `refs/heads/${BRANCH}` || push.deleted) return 204;
  kick({ why: `push ${String(push.after).slice(0, 8)} via ${via}`, delivery, after: push.after, pushedAt: typeof push.repository?.pushed_at === "number" ? push.repository.pushed_at * 1000 : undefined });
  return 202;
}

let relayDown = 0; // failed connects in a row: the next waits longer, up to a minute, and only the first is logged
function connectRelay() {
  if (!RELAY || !webhookSecret) return;
  // The relay lets in a runner whose key hashes to the SHA-256 in its config: this HMAC of the webhook's secret, so
  // there's no second secret to keep (relay/wrangler.jsonc says how to get the hash).
  const key = createHmac("sha256", webhookSecret).update("appos-deploy-runner").digest("hex");
  let alive = Date.now();
  let pinger;
  const ws = new WebSocket(`${RELAY}?key=${key}`);
  ws.onopen = () => {
    relayDown = 0;
    log("relay: connected");
    pinger = setInterval(() => {
      if (Date.now() - alive > 75_000) ws.close();
      else ws.send("ping");
    }, 30_000);
    // A push while it was away: the relay sends its last delivery, and this checks main besides.
    kick({ why: "relay connected" });
  };
  ws.onmessage = (m) => {
    alive = Date.now();
    if (m.data === "pong") return;
    try {
      onDelivery(JSON.parse(m.data), "relay");
    } catch (e) {
      log(`relay: a message that isn't a delivery: ${e.message}`);
    }
  };
  ws.onclose = (e) => {
    clearInterval(pinger);
    const wait = Math.min(60_000, 1000 * 2 ** relayDown++);
    if (relayDown === 1) log(`relay: closed (${e.code}); trying again, every minute at most`);
    setTimeout(connectRelay, wait);
  };
  ws.onerror = () => {};
}

async function poll() {
  try {
    if (!running && (await remoteHead()) !== state.deployed) kick({ why: "poll" });
  } catch (e) {
    log(`poll: ${e.message}`);
  }
}

const server = createServer((req, res) => {
  const reply = (code, body) => {
    res.writeHead(code, { "content-type": "application/json" });
    res.end(body === undefined ? "" : JSON.stringify(body, null, 2));
  };
  if (req.method === "GET" && req.url === "/") return reply(200, { deployed: state.deployed, running: current ?? false, queued: dirty, relay: RELAY ?? null, recent });
  if (req.method === "POST" && req.url === "/kick") {
    kick({ why: "kick" });
    return reply(202, { queued: true });
  }
  if (req.method === "POST" && req.url === "/github") {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const h = req.headers;
      try {
        reply(onDelivery({ event: h["x-github-event"], delivery: h["x-github-delivery"], signature: h["x-hub-signature-256"], body: Buffer.concat(chunks).toString("utf8") }, "webhook"));
      } catch {
        reply(400);
      }
    });
    return;
  }
  reply(404);
});

await setup();
server.listen(PORT, () => log(`listening on :${PORT}; relay ${RELAY ?? "off"}; deployed ${state.deployed ?? "nothing yet"}`));
connectRelay();
setInterval(poll, POLL_MS);
kick({ why: "start" });
