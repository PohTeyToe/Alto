#!/usr/bin/env node
// appOS's deploy runner (README.md): deploys main on every push, from one warm machine.
//
// A push reaches it from the relay Worker (relay/worker.ts) over a WebSocket, or as a GitHub webhook POSTed straight
// to /github; either way its signature is checked here. A push marks main dirty: when no deploy is running one starts,
// and pushes during a deploy are one more after it, of the newest main. A poll of main every minute (and each
// reconnect to the relay) catches a push whose event was lost.
//
// A deploy: fetch main into a warm checkout, install only when a lockfile or package.json moved (or pnpm did), then
// the commit's own scripts/deploy.mjs build, sign and deploy, the same steps the Deploy workflow runs. It deploys
// newest-wins: main having moved meanwhile, or a newer commit being live, stops it. Every command has a time limit.
//
// A push from this Mac starts sooner: appOS's pre-push hook (scripts/pre-push.sh) POSTs the commit to /prepush as git
// starts sending it. The commit is fetched from the Mac's appOS clone (its .git mounted read-only at /host/appos.git:
// builder worktrees share its objects) and built, with no secret; once GitHub says main is that commit, by its push
// event or an ls-remote every 300 ms, whichever comes first, it's signed and deployed as any push is. A push GitHub
// refused, or main moving to another commit, drops it within 20 s, and its node_modules go (the next deploy installs
// anew), since code that never became main ran in them. A commit that isn't in that clone waits for its push event.
//
// Every git, install, build and deploy runs as the node user (uid 1000); this process runs as root only to read the
// secrets, which stay root's alone in /run/secrets, and hands each step only the one it needs, as the workflow does:
//   deploy_key             read-only SSH deploy key of assistant-ui/appOS
//   webhook_secret         the GitHub webhook's secret (the relay holds none: deliveries are checked here)
//   cloudflare_api_token   deploys appos, appos-cloud and appos-sandbox
//   appos_cli_release_key  signs the CLI's release (only the sign step has it)
//
// Each run is a line of logs/runs.jsonl (its phases' times) and a line of logs/runner.log; its whole output is
// logs/runs/<sha>.log. A failed deploy's line says "deploy failed", which nomOS's error sources read from the Mac.
// GET / is the runner's state and last runs; POST /kick deploys main now (even when deployed already); GET /main is
// main's head on GitHub (scripts/deploy.mjs asks it); POST /prepush with a sha is the pre-push hook's.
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
const WORK = join(DATA, "work"); // node's: scripts/deploy.mjs's folder (the CLI release, the dashboard version)
const STATE_FILE = join(DATA, "state.json");
const HOST_GIT = process.env.HOST_GIT ?? "/host/appos.git"; // the Mac's clone, read-only (compose.yaml)
const CONFIRM_MS = 20_000;
const UNCONFIRMED_HOME = join(DATA, "unconfirmed-home"); // the home and caches of a pre-push's build, before GitHub has it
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

/**
 * Runs a command, its output appended to `out` (a run's log); resolves with its exit code. Past `limit` (2 minutes
 * unless said) its whole process group is stopped (SIGTERM, then SIGKILL 5 s on) and it fails, so a hung git or wrangler fails the deploy, is logged
 * as one, and the next push runs.
 */
function run(cmd, args, { cwd = TREE, env = {}, asRoot = false, out, quiet = false, limit = 120_000 } = {}) {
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
      detached: true,
    });
    let text = "";
    const take = (d) => {
      text += d;
      if (out && !quiet) appendFileSync(out, d);
    };
    child.stdout.on("data", take);
    child.stderr.on("data", take);
    let timedOut = false;
    // SIGTERM first: scripts/deploy.mjs kills its parts (each in a process group of its own) on it; then SIGKILL.
    const kill = (signal) => {
      try {
        process.kill(-child.pid, signal);
      } catch {}
    };
    let hard;
    const timer = setTimeout(() => {
      timedOut = true;
      kill("SIGTERM");
      hard = setTimeout(() => kill("SIGKILL"), 5000);
    }, limit);
    let ended = false;
    const end = (r) => {
      if (ended) return;
      ended = true;
      clearTimeout(timer);
      clearTimeout(hard);
      done(r);
    };
    child.on("error", (e) => end({ code: 127, text: e.message }));
    child.on("close", (code) => end(timedOut ? { code: 124, text: `${text}\ntimed out after ${limit / 1000}s: killed\n` } : { code: code ?? 1, text }));
    // Killed for its time limit, it's done when it exits: its output pipes can stay open in what it handed them to (an
    // ssh client passes them to the kept master), and "close" would wait for that.
    child.on("exit", () => timedOut && end({ code: 124, text: `${text}\ntimed out after ${limit / 1000}s: killed\n` }));
  });
}
const must = async (label, ...a) => {
  const r = await run(...a);
  if (r.code !== 0) throw new Error(`${label} failed (exit ${r.code}): ${r.text.trim().split("\n").slice(-3).join(" | ").slice(0, 300)}`);
  return r.text;
};

// One SSH connection to GitHub kept open (the minute's poll keeps it up): a fetch skips the handshake, ~0.4 s. A git
// through it that fails or passes 8 s (one takes ~0.4 s) is killed, the connection's socket removed, and tried once more
// on a connection of its own, for 40 s, so a dead or stalled connection costs one git 8 s at most.
const CONTROL = join(DATA, "ssh", "github.sock");
const SSH = `ssh -i ${SSH_KEY} -o IdentitiesOnly=yes -o UserKnownHostsFile=/app/known_hosts -o StrictHostKeyChecking=yes -o ConnectTimeout=10`;
const SHARED = `${SSH} -o ControlMaster=auto -o ControlPath=${CONTROL} -o ControlPersist=5m`;
const ALONE = `${SSH} -o ControlMaster=no -o ControlPath=none`;

/** git on GitHub, as root with the deploy key: through the kept connection, else on a connection of its own. */
async function rootGit(args, out) {
  const git = (ssh, limit) => run("git", ["-C", MIRROR, ...args], { asRoot: true, cwd: DATA, env: { GIT_SSH_COMMAND: ssh }, out, limit });
  let r = await git(SHARED, 8000);
  if (r.code !== 0) {
    rmSync(CONTROL, { force: true });
    log(`ssh: git ${args[0]} through the kept connection ${r.code === 124 ? "passed 8 s" : "failed"}; its socket removed, trying on a connection of its own`);
    r = await git(ALONE, 40_000);
  }
  if (r.code !== 0) throw new Error(`git ${args[0]} failed (exit ${r.code}): ${r.text.trim().split("\n").slice(-3).join(" | ").slice(0, 300)}`);
  return r.text;
}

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
  // Its line among ssh's (a kept connection that broke says so, and ssh connects anew by itself).
  const sha = /^([0-9a-f]{40})\s+refs\/heads\//m.exec(text)?.[1];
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

/** What else was asked alongside a pre-push that's dropped (a push, a kick) is asked again. */
function requeue(reasons) {
  const rest = reasons.filter((r) => !r.prepush);
  if (rest.length) {
    pending.unshift(...rest);
    dirty = true;
  }
}

/**
 * After a pre-push GitHub didn't confirm, whatever the outcome: nothing it built or ran survives into the next
 * deploy. The work tree is cleaned whole, every workspace's node_modules too (the next deploy installs anew), and the
 * build's own home goes.
 */
async function dropUnconfirmed(out) {
  state = { ...state, installed: undefined };
  saveState(state);
  if (existsSync(join(TREE, ".git"))) await run("git", ["clean", "-qffdx"], { out, limit: 120_000 });
  await run("rm", ["-rf", UNCONFIRMED_HOME, join(WORK, "run")], { cwd: DATA, out, limit: 60_000 });
}

/** Push events by commit, for a pre-push run waiting on its own. */
const pushSeen = new Map();

/**
 * Whether GitHub took a commit pushed from this Mac: main is it, by its push event or an ls-remote every 300 ms, within
 * 20 s. Main moving to a third commit (neither the one it was nor this) is a no.
 */
function confirmation(sha) {
  let settle;
  let done = false;
  const promise = new Promise((resolve) => (settle = (r) => done || ((done = true), pushSeen.delete(sha), resolve({ ...r, at: Date.now() }))));
  pushSeen.set(sha, () => settle({ ok: true, by: "push event" }));
  void (async () => {
    const until = Date.now() + CONFIRM_MS;
    let before;
    while (!done && Date.now() < until) {
      const head = await remoteHead().catch(() => undefined);
      if (head === sha) return settle({ ok: true, by: "ls-remote" });
      if (head && before === undefined) before = head;
      else if (head && head !== before) return settle({ ok: false, why: `main moved to ${head.slice(0, 8)}` });
      await new Promise((r) => setTimeout(r, 300));
    }
    settle({ ok: false, why: `main wasn't it within ${CONFIRM_MS / 1000} s` });
  })();
  return { promise, stop: () => settle({ ok: false, why: "stopped" }) };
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

  // 1. The newest main: fetched into root's mirror with the deploy key, then into node's checkout from there. Or a
  // commit being pushed from this Mac (the last thing asked was its pre-push), from the Mac's clone.
  const prepush = reasons.at(-1)?.prepush;
  let sha;
  let confirmed;
  if (prepush) {
    if ((await run("git", ["-C", HOST_GIT, "cat-file", "-e", `${prepush}^{commit}`], { cwd: DATA, quiet: true, limit: 5000 })).code !== 0) {
      log(`pre-push ${prepush.slice(0, 8)}: not in ${HOST_GIT}; its push event deploys it`);
      requeue(reasons);
      return;
    }
    sha = prepush;
    confirmed = confirmation(sha);
  } else {
    await rootGit(["fetch", "-q", "--depth=1", "--no-tags", "origin", `+refs/heads/${BRANCH}:refs/heads/${BRANCH}`]);
    sha = (await must("git rev-parse", "git", ["-C", MIRROR, "rev-parse", BRANCH], { asRoot: true, cwd: DATA })).trim();
  }
  // A kick, or a deploy that found an older commit's Worker under a newer dashboard, deploys main even when it's
  // deployed already (each Worker unchanged from what's live is skipped).
  const force = reasons.some((r) => r.force);
  if (sha === state.deployed && !force) {
    confirmed?.stop();
    log(`main ${sha.slice(0, 8)} is deployed already (${reasons.map((r) => r.why).join(", ")})`);
    return;
  }
  // A commit that failed is tried again only when asked (its push, or POST /kick), not on every poll or reconnect.
  if (sha === state.failed && !reasons.some((r) => r.after === sha || r.force || r.prepush === sha)) return;
  const out = join(LOGS, "runs", `${sha}.log`);
  writeFileSync(out, `${new Date().toISOString()} deploying ${sha} for ${JSON.stringify(reasons)}\n`);
  current = { sha, startedAt: new Date(t0).toISOString(), phase: "fetch", ...(prepush && { prepush: true }) };
  const record = { sha, startedAt: new Date(t0).toISOString(), reasons, times, parts: {}, ...(prepush && { prepush: true }) };
  // Whether this commit is (or was) GitHub's main: a pre-push isn't until GitHub confirms it.
  let trusted = !prepush;
  try {
    if (!existsSync(join(TREE, ".git"))) await must("git init", "git", ["init", "-q", TREE], { out });
    if (prepush) await must("git fetch", "git", ["fetch", "-q", "--depth=1", "--no-tags", "--upload-pack=git -c uploadpack.allowAnySHA1InWant=true upload-pack", HOST_GIT, sha], { out });
    else await must("git fetch", "git", ["fetch", "-q", "--depth=1", "--no-tags", MIRROR, `+refs/heads/${BRANCH}:refs/remotes/mirror/${BRANCH}`], { out });
    await must("git checkout", "git", ["checkout", "-qf", "--detach", sha], { out });
    // Everything the last run built or left goes; the installed node_modules (and the caches in them) stay.
    await must("git clean", "git", ["clean", "-qffdx", "-e", "node_modules"], { out });
    lap("fetch");

    // 2. Install only when the lockfile or a package.json moved since the last install.
    current.phase = "install";
    const key = await installKey();
    if (key !== state.installed || !existsSync(join(TREE, "node_modules", ".modules.yaml"))) {
      // Forgotten first: an install that fails halfway leaves node_modules that match no key, so the next run installs.
      state = { ...state, installed: undefined };
      saveState(state);
      await must("pnpm install", "pnpm", ["install", "--frozen-lockfile", "--ignore-scripts", "--prefer-offline", "--store-dir", STORE], { out, limit: 600_000 });
      state = { ...state, installed: key };
      saveState(state);
      record.installed = true;
    }
    lap("install");

    // 3-5. The deploy itself is the commit's own scripts/deploy.mjs, the workflow's too: build (no secret), sign (the
    // release key alone), deploy (the Cloudflare token alone). Meanwhile main is looked at again: when it moved, this
    // commit isn't deployed and the newest is next.
    // Which commits get a secret: only one GitHub's main has been (fetched from GitHub as main, or a pre-push GitHub
    // confirmed as main). Anything else runs build alone, with none.
    const base = { APPOS_DEPLOY_SHA: sha, CLOUDFLARE_ACCOUNT_ID: ACCOUNT };
    const step = async (name, env) => {
      current.phase = name;
      // An unconfirmed commit's build gets a home and caches of its own, removed after (dropUnconfirmed).
      const home = trusted ? {} : (mkdirSync(UNCONFIRMED_HOME, { recursive: true }), chownSync(UNCONFIRMED_HOME, UID, GID), { HOME: UNCONFIRMED_HOME, XDG_CACHE_HOME: join(UNCONFIRMED_HOME, "cache") });
      // Longer than deploy.mjs's own deadline (4 min), which kills its parts first.
      const r = await run("node", ["scripts/deploy.mjs", name, join(WORK, "run")], { env: { ...base, ...home, ...env }, out, limit: 300_000 });
      const summary = JSON.parse(/^deploy\.mjs: (.*)$/m.exec(r.text)?.[1] ?? "{}");
      Object.assign(record.parts, summary.parts ?? {});
      if (r.code === 3) return { ...summary, olderUnder: true };
      if (r.code !== 0) throw new Error(`${name} failed (exit ${r.code}): ${(summary.errors ?? []).join("; ") || r.text.trim().split("\n").slice(-3).join(" | ").slice(0, 300)}`);
      lap(name);
      return summary;
    };
    await step("build", {});
    if (prepush) {
      current.phase = "confirm";
      const c = await confirmed.promise;
      lap("confirm");
      if (!c.ok) {
        log(`pre-push ${sha.slice(0, 8)} dropped: ${c.why}`);
        Object.assign(record, { dropped: c.why, total: Date.now() - t0 });
        return;
      }
      trusted = true;
      record.confirmedBy = c.by;
      record.confirmedAt = new Date(c.at).toISOString();
    }
    const releaseKey = secret("appos_cli_release_key");
    if (releaseKey) await step("sign", { APPOS_CLI_RELEASE_KEY: releaseKey });
    const token = secret("cloudflare_api_token");
    if (!token) throw new Error(`no cloudflare_api_token in ${SECRETS}`);
    // deploy.mjs asks this runner for main's head (GET /main) before deploying and again right before the promote.
    const deployed = await step("deploy", { CLOUDFLARE_API_TOKEN: token, APPOS_DEPLOY_MAIN_URL: `http://127.0.0.1:${PORT}/main` });
    if (deployed.olderUnder) {
      log(`${sha.slice(0, 8)}'s cloud or sandbox may be live under a newer dashboard (${(deployed.live ?? deployed.main)?.slice(0, 8)}): deploying main again`);
      record.superseded = deployed.live ?? deployed.main;
      kick({ why: "older Worker under a newer dashboard", force: true });
      return;
    }
    if (deployed.superseded) {
      // Main moved: its newest deploys next, push event or not.
      if (deployed.main) dirty = true;
      log(`${sha.slice(0, 8)} not deployed: ${deployed.main ? `main moved to ${deployed.main.slice(0, 8)}` : `${deployed.live?.slice(0, 8)}, newer, is live`}`);
      record.superseded = deployed.main ?? deployed.live;
      return;
    }

    state = { ...state, deployed: sha, failed: undefined };
    saveState(state);
    const liveAt = Date.now();
    // The push of this sha, when its event came: GitHub's pushed_at is whole seconds, so push to live is ±1 s.
    const push = reasons.find((r) => r.after === sha && r.pushedAt);
    Object.assign(record, { ok: true, total: liveAt - t0, liveAt: new Date(liveAt).toISOString(), ...(push && { pushToLive: liveAt - push.pushedAt, eventAfter: push.at - push.pushedAt }) });
    // A pre-push run: from GitHub having the commit (its first sight of it) to live.
    if (record.confirmedAt) record.confirmedToLive = liveAt - Date.parse(record.confirmedAt);
    const since = push ? ` (push to live ${secs(record.pushToLive)})` : record.confirmedAt ? ` (pre-push; on GitHub to live ${secs(record.confirmedToLive)}, seen by ${record.confirmedBy})` : "";
    log(`deployed ${sha.slice(0, 8)} in ${secs(record.total)}${since}: ${Object.entries(times).map(([k, v]) => `${k} ${secs(v)}`).join(", ")}; ${summarize(record.parts)}`);
  } catch (e) {
    lap(current?.phase ?? "fail");
    Object.assign(record, { ok: false, total: Date.now() - t0, error: e instanceof Error ? e.message : String(e) });
    state = { ...state, failed: sha };
    saveState(state);
    log(`deploy failed: ${sha.slice(0, 8)} at ${current?.phase}: ${record.error} (logs/runs/${sha}.log)`);
  } finally {
    confirmed?.stop();
    if (!trusted) {
      await dropUnconfirmed(out).catch((e) => log(`pre-push ${sha.slice(0, 8)}: cleaning up after it failed: ${e.message}`));
      requeue(reasons);
    }
    appendFileSync(join(LOGS, "runs.jsonl"), `${JSON.stringify(record)}\n`);
    recent.unshift(record);
    recent.length = Math.min(recent.length, 20);
  }
}

const secs = (ms) => `${(ms / 1000).toFixed(1)}s`;
/** Each part's time, and whether it was unchanged and skipped (deploy-worker.mjs's own line). */
const summarize = (parts) => Object.entries(parts).map(([k, v]) => `${k} ${v.skipped ? "unchanged " : ""}${secs(v.ms)}`).join(", ");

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
  pushSeen.get(push.after)?.();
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
  if (req.method === "GET" && req.url === "/main") {
    remoteHead().then(
      (sha) => (res.writeHead(200, { "content-type": "text/plain" }), res.end(sha)),
      (e) => (res.writeHead(502), res.end(e.message)),
    );
    return;
  }
  if (req.method === "POST" && req.url === "/kick") {
    kick({ why: "kick", force: true });
    return reply(202, { queued: true });
  }
  if (req.method === "POST" && req.url === "/prepush") {
    // A commit, from the Mac's pre-push hook (the port is bound to its loopback). It must carry the hook's header,
    // which a web page can't send without a CORS preflight this never answers. Its commit is only built, with no
    // secret, until GitHub's main is it.
    if (req.headers["x-appos-prepush"] !== "1") return reply(403);
    let body = "";
    req.on("data", (c) => (body += c).length > 100 && req.destroy());
    req.on("end", () => {
      const sha = body.trim();
      if (!/^[0-9a-f]{40}$/.test(sha)) return reply(400);
      kick({ why: `pre-push ${sha.slice(0, 8)}`, prepush: sha });
      reply(202, { queued: true });
    });
    return;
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
