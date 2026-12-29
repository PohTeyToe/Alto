#!/usr/bin/env node
// After a landing that changed what the shell is built from: whether an app's tab opens in the shell of the landed commit
// (check-shell-load.mjs). `pnpm land` starts it right after the push (scripts/land.mjs) and doesn't wait: nothing is held
// for it, the deploy either. It checks out the commit in a folder of its own, installs and builds there, so what happens
// in the lander's worktree meanwhile, or to it, doesn't matter.
//
// A tab that doesn't open is said in the lander's terminal, with the command that takes the landing back, and in the log of
// Alto's health check (infra/health: "… alto health: …"), which nomOS's error sources read: so it's seen when nobody looks
// at that terminal any more. The next landed shell that has the commit in it and opens says the same after "over: ".
//   node scripts/checks/check-landed-shell.mjs <main before> <landed commit> [<run>]
import { execFile } from "node:child_process";
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const [base, sha, run] = process.argv.slice(2);
const HEALTH = process.env.ALTO_HEALTH_LOGS ?? join(homedir(), ".alto-deploy-runner/logs/health");
const LOG = join(HEALTH, "health.log");
/** What its lines in the log begin with, after their time; the commit follows. */
const LINE = "alto health: an app's tab doesn't open in the shell landed as ";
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

/** The commits whose line in the log no later one says is over, and that `sha` has in it: their tabs open again. */
async function openLines() {
  if (!existsSync(LOG)) return [];
  const open = new Map();
  for (const line of readFileSync(LOG, "utf8").split("\n")) {
    const text = line.replace(/^\S+ /, "");
    if (text.startsWith(LINE)) open.set(text, text.slice(LINE.length).split(" ")[0]);
    else if (text.startsWith(`over: ${LINE}`)) open.delete(text.slice("over: ".length));
  }
  const mine = [];
  for (const [text, commit] of open) if (await git("merge-base", "--is-ancestor", commit, sha).then(() => true, () => false)) mine.push(text);
  return mine;
}

const dir = mkdtempSync(join(tmpdir(), "alto-landed-"));
const tree = join(dir, "alto");
const here = at(tree);
try {
  await git("worktree", "add", "--detach", "--quiet", tree, sha);
  try {
    await here("pnpm", "install", "--frozen-lockfile", "--prefer-offline", "--ignore-scripts");
    await here("pnpm", "dashboard:build:shell");
  } catch (e) {
    // A build that fails is the deploy's to say too: the runner builds the same commit.
    tell(`\nland: the shell of ${short} wasn't opened, as it doesn't build here:\n${whatFailed(words(e))}`);
    process.exitCode = 1;
  }
  if (!process.exitCode) {
    try {
      const { stdout } = await here("node", "scripts/checks/check-shell-load.mjs");
      tell(`land: ${short}: ${stdout.trim()}`);
      if (/tab opened/.test(stdout)) for (const text of await openLines()) note(`over: ${text}`);
    } catch (e) {
      const why = words(e);
      const first = (why.split("\n")[1] ?? why).trim();
      tell(`\n${"!".repeat(72)}\nland: ${short} is on main, and no app's tab opens in its shell:\n${why}\nThis takes it back:\n  ${await takeBack()}\n${"!".repeat(72)}`);
      note(`${LINE}${short} (${first}${run ? `; run ${run}` : ""})`);
      process.exitCode = 1;
    }
  }
} catch (e) {
  tell(`\nland: the shell of ${short} wasn't checked: ${words(e)}`);
  process.exitCode = 1;
} finally {
  await git("worktree", "remove", "--force", tree).catch(() => {});
  rmSync(dir, { recursive: true, force: true });
}
