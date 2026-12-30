#!/usr/bin/env node
// After a landing that changed what the shell is built from: whether an app's tab opens in the shell of the landed commit
// (check-shell-load.mjs). `pnpm land` starts it right after the push (scripts/land.mjs) and doesn't wait: nothing is held
// for it, the deploy either. It checks out the commit in a folder of its own, installs and builds there, so what happens
// in the lander's worktree meanwhile, or to it, doesn't matter.
//
// Three answers, each in the lander's terminal, when there is one:
//   it opens
//   it doesn't: with the command that takes the landing back, and a line in the log of Alto's health check (infra/health:
//     "… alto health: …"), which nomOS's error sources read, with whose commit it is: most landings have no terminal. The
//     next landed shell that has the commit in it and opens says the same after "over: "
//   it couldn't look (no browser, an install that fails): what is missing, and nothing against the landing. In the log
//     once, till a later look runs, which says it's over. Not there: no network (the health check keeps quiet then too),
//     and a shell that doesn't build, which the deploy says.
//   node scripts/checks/check-landed-shell.mjs <main before> <landed commit> [<run>]
import { execFile } from "node:child_process";
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const [base, sha, run] = process.argv.slice(2);
const HEALTH = process.env.ALTO_HEALTH_LOGS ?? join(homedir(), ".alto-deploy-runner/logs/health");
const LOG = join(HEALTH, "health.log");
/** What its lines in the log begin with, after their time: a shell whose tab doesn't open, its commit next; and no look. */
const SHUT = "alto health: an app's tab doesn't open in the shell landed as ";
const BLIND = "alto health: landed shells aren't looked at ";
/** To the lander's terminal, which land.mjs hands over as this fd and which may be gone by now; run by hand, to this one. */
const LANDER = Number(process.env.LANDER_FD ?? 2);
function tell(line) {
  try {
    writeSync(LANDER, `${line}\n`);
  } catch {}
}

const root = process.cwd();
const exec = promisify(execFile);
const at = (cwd, limit = 5 * 60_000) => (cmd, ...args) => exec(cmd, args, { cwd, maxBuffer: 64 << 20, timeout: limit, killSignal: "SIGKILL" });
const clone = (await at(root)("git", "rev-parse", "--path-format=absolute", "--git-common-dir")).stdout.trim();
// Not in the lander's worktree: it may be removed meanwhile.
process.chdir(tmpdir());
const git = (...args) => at(tmpdir())("git", `--git-dir=${clone}`, ...args);
const short = sha.slice(0, 9);
const note = (line) => existsSync(HEALTH) && appendFileSync(LOG, `${new Date().toISOString()} ${line}\n`);
const words = (e) => `${e.stdout ?? ""}${e.stderr ?? ""}`.trim() || e.message;

/** The part of a build's output that says why it failed: from its first error on, or its end. */
function whatFailed(out) {
  const lines = out.split("\n");
  const from = lines.findIndex((l) => /\berror\b/i.test(l));
  return (from < 0 ? lines.slice(-15) : lines.slice(from, from + 15)).map((l) => l.slice(0, 300)).join("\n");
}

/** One line for a shell: what takes the landing back, whole. */
async function takeBack() {
  const commits = (await git("rev-list", `${base}..${sha}`)).stdout.split("\n").filter(Boolean);
  const said = commits.map((c) => ` -m "This reverts commit ${c}."`).join("");
  return `cd '${root}' && git revert --no-commit ${base.slice(0, 9)}..${short} && git commit -m "Take back ${short}: no app's tab opened in its shell"${said} && pnpm land${run ? ` --run ${run}` : ""}`;
}

/** The lines in the log that begin with `start` and that no later one says is over. */
function open(start) {
  if (!existsSync(LOG)) return [];
  const lines = new Set();
  for (const line of readFileSync(LOG, "utf8").split("\n")) {
    const text = line.replace(/^\S+ /, "");
    if (text.startsWith(start)) lines.add(text);
    else if (text.startsWith(`over: ${start}`)) lines.delete(text.slice("over: ".length));
  }
  return [...lines];
}
const over = (lines) => lines.forEach((text) => note(`over: ${text}`));

/** It couldn't look: said, and in the log unless a line there says so already. */
function blind(why, logged = true) {
  tell(`\nland: ${short} is on main, and its shell wasn't looked at: ${why}`);
  const first = why.split("\n").find((l) => /[a-z]/i.test(l))?.trim().slice(0, 200);
  if (logged && !open(BLIND).length) note(`${BLIND}(${first})`);
}

/** Whether an app's tab opened, told and logged. */
async function look() {
  try {
    const { stdout } = await here("node", "scripts/checks/check-shell-load.mjs");
    tell(`land: ${short}: ${stdout.trim()}`);
    over(open(BLIND));
    // Those whose commit this one has in it.
    for (const text of open(SHUT)) if (await git("merge-base", "--is-ancestor", text.slice(SHUT.length).split(" ")[0], sha).then(() => true, () => false)) over([text]);
  } catch (e) {
    const why = words(e);
    // The check's answer is its exit code (check-shell-load.mjs). 4: another host or the network kept it from seeing
    // anything, which is said and not logged, as it is nobody's here. 5: the shell opens an app and this app doesn't,
    // which is the app's release: said, and the health check is what raises it. 3: no app's tab opens in this shell.
    // Anything else is a look that didn't come off (it crashed, it was killed).
    if (e.code === 4) return tell(`\nland: ${short} is on main, and its shell couldn't be looked at: ${why}`);
    if (e.code === 5) return over(open(BLIND)), tell(`\nland: ${short} is on main. ${why}`);
    if (e.code !== 3) return blind(why);
    over(open(BLIND));
    tell(`\n${"!".repeat(72)}\nland: ${short} is on main, and no app's tab opens in its shell:\n${why}\nThis takes it back:\n  ${await takeBack()}\n${"!".repeat(72)}`);
    const [author, subject] = (await git("log", "-1", "--format=%an%x00%s", sha)).stdout.trim().split("\0");
    note(`${SHUT}${short} (${(why.split("\n")[1] ?? why).trim()}; "${subject}" by ${author}${run ? `, run ${run}` : ""}; it goes back with git revert ${base.slice(0, 9)}..${short})`);
  }
}

const dir = mkdtempSync(join(tmpdir(), "alto-landed-"));
const tree = join(dir, "alto");
const here = at(tree);
try {
  await git("worktree", "add", "--detach", "--quiet", tree, sha);
  await here("pnpm", "install", "--frozen-lockfile", "--prefer-offline", "--ignore-scripts");
  const failed = await here("pnpm", "dashboard:build:shell").then(() => undefined, words);
  if (failed) blind(`it doesn't build here:\n${whatFailed(failed)}`, false);
  else await look();
} catch (e) {
  blind(whatFailed(words(e)));
} finally {
  await git("worktree", "remove", "--force", tree).catch(() => {});
  rmSync(dir, { recursive: true, force: true });
}
