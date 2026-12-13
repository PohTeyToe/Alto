#!/usr/bin/env node
// pnpm land: puts this worktree's commits on main. Run it from a builder's worktree, with everything committed.
//   1. fetch main, and rebase onto it (a conflict stops it, naming the files; the rebase is left for you to finish).
//      pnpm land --run <agent id> (the builder's): each commit being landed gets a `Run: <id>` trailer (git rebase
//      --trailer), so a review finding about it reaches the builder that made it. Without it, no trailer.
//   2. typecheck what the branch's commits can break (scripts/typecheck-changed.mjs), and install first when the lockfile moved
//   3. push HEAD to main. Main having moved meanwhile: fetch, rebase and push again, up to 5 times, typechecking again
//      only when what came in touches what was checked
// A land that fails at a step (fetch, rebase, install, typecheck, push) leaves a line in the machine's failure log,
// ~/.local/state/appos/land-failures.log (nomOS Server reads it as error cases): the step and the error's first line.
// It never stashes, force-pushes or skips the pre-push hook. The hook (scripts/pre-push.sh) still runs its other
// checks; it leaves out the typecheck of a commit this script just typechecked (APPOS_LAND_TYPECHECKED).
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { affected, changedFiles, exec, names, readers, TSC, typecheck } from "./typecheck-changed.mjs";

const TRIES = 5;
const argv = process.argv.slice(2).filter((a) => a !== "--");
if (argv.length && (argv.length !== 2 || argv[0] !== "--run" || !/^[\w.-]{1,100}$/.test(argv[1]))) {
  console.error("usage: pnpm land [--run <agent id>]   (the id: letters, digits, ., _ and -)");
  process.exit(1);
}
/** The trailer each landed commit gets, when a run is named. */
const TRAILER = argv.length ? ["--trailer", `Run: ${argv[1]}`] : [];
const ROOT = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
process.chdir(ROOT);

/** The step land is at, for its failure's line. */
let step = "";

/** A failed land, one line in the machine's failure log; never throws. */
function logFailure(message) {
  try {
    const dir = join(process.env.XDG_STATE_HOME || join(homedir(), ".local", "state"), "appos");
    mkdirSync(dir, { recursive: true });
    const first = message.split("\n").find((l) => /\berror\b/i.test(l)) ?? message.split("\n", 1)[0];
    appendFileSync(join(dir, "land-failures.log"), `${new Date().toISOString()} appOS ${step}: ${first.trim().slice(0, 300)}${TRAILER.length ? ` (run ${argv[1]})` : ""}\n`);
  } catch {
    // Nowhere to write: the terminal still says it.
  }
}

async function git(args, env) {
  const r = await exec("git", args, env);
  if (r.code !== 0) throw new Error(`git ${args[0]} failed:\n${r.out.trim()}`);
  return r.stdout;
}

let t = Date.now();
/** One line per phase, with its time. */
function phase(name, what = "") {
  const now = Date.now();
  console.log(`land: ${name} ${((now - t) / 1000).toFixed(1)}s${what ? `: ${what}` : ""}`);
  t = now;
}

// ---- land

async function fetchMain() {
  await git(["fetch", "-q", "origin", "main"]);
  return (await git(["rev-parse", "refs/remotes/origin/main"])).trim();
}

/**
 * Rebases onto origin/main. With a run named, each rebased commit ends with exactly one Run trailer, this run's: one
 * already there (another run's land that stopped after its rebase) is replaced (trailer.Run.ifExists=replace). A
 * conflict stops land with the rebase left in progress.
 */
async function rebase(onto) {
  step = "rebase";
  const r = await exec("git", ["-c", "trailer.Run.ifExists=replace", "rebase", "-q", ...TRAILER, onto]);
  if (r.code === 0) return;
  const conflicted = (await exec("git", ["diff", "--name-only", "--diff-filter=U"])).stdout.split("\n").filter(Boolean);
  if (!conflicted.length) throw new Error(`git rebase failed:\n${r.out.trim()}`);
  throw new Error(
    `land: rebasing onto main conflicts in:\n${conflicted.map((f) => `  ${f}`).join("\n")}\n` +
      "Resolve them, git add them and git rebase --continue, then pnpm land again (or git rebase --abort).",
  );
}

/** pnpm install, when the lockfile changed between two commits. */
async function installIfMoved(from, to) {
  if (!(await changedFiles(from, to)).includes("pnpm-lock.yaml")) return;
  step = "install";
  const r = await exec("pnpm", ["install", "--frozen-lockfile", "--prefer-offline"]);
  if (r.code !== 0) throw new Error(`pnpm install failed:\n${r.out.trim()}`);
  phase("install", "the lockfile moved");
}

/** Pushes HEAD to main: "landed", "moved" (main moved first: try again), or throws. */
async function push(checked) {
  step = "push";
  const r = await exec("git", ["push", "--porcelain", "origin", "HEAD:refs/heads/main"], { APPOS_LAND_TYPECHECKED: checked });
  if (r.code === 0) return "landed";
  if (/\[rejected\].*\((fetch first|non-fast-forward)\)|\[remote rejected\].*(cannot lock|incorrect old value|failed to update ref)/.test(r.out)) return "moved";
  throw new Error(`git push failed:\n${r.out.trim()}`);
}

try {
  if ((await git(["status", "--porcelain", "--untracked-files=no"])).trim()) {
    throw new Error("land: this worktree has uncommitted changes; commit them (or discard them) first.");
  }
  if (!existsSync(TSC)) throw new Error("land: no node_modules here; pnpm install first.");
  const start = (await git(["rev-parse", "HEAD"])).trim();
  step = "fetch";
  let main = await fetchMain();
  phase("fetch", main.slice(0, 8));
  if ((await git(["rev-list", "--count", `${main}..HEAD`])).trim() === "0") throw new Error("land: nothing to land; HEAD is on main already.");
  await rebase(main);
  phase("rebase", `${(await git(["rev-list", "--count", `${main}..HEAD`])).trim()} commit(s) onto main`);
  await installIfMoved(start, "HEAD");

  const first = await affected(await changedFiles(main, "HEAD"));
  let checkedList = first.list;
  step = "typecheck";
  await typecheck(checkedList);
  phase("typecheck", `${names(checkedList)}${first.why ? ` (${first.why})` : ""}`);

  for (let attempt = 1; ; attempt++) {
    const head = (await git(["rev-parse", "HEAD"])).trim();
    const result = await push(head);
    if (result === "landed") {
      phase("push", attempt > 1 ? `try ${attempt}` : "");
      console.log(`land: landed ${head}`);
      break;
    }
    phase("push", `main moved (try ${attempt} of ${TRIES})`);
    if (attempt === TRIES) throw new Error(`land: main kept moving; ${TRIES} pushes refused. Run pnpm land again.`);
    const before = head;
    const oldMain = main;
    step = "fetch";
    main = await fetchMain();
    await rebase(main);
    phase("rebase", `onto ${main.slice(0, 8)}`);
    await installIfMoved(before, "HEAD");
    // What the commits can break on the new main (what came in may have made another program read them), checked
    // again where what came in touches it too, and wherever it wasn't checked before.
    const tree = await readers();
    const now = (await affected(await changedFiles(main, "HEAD"), tree)).list;
    const touched = (await affected(await changedFiles(oldMain, main), tree)).list;
    const again = now.filter((p) => touched.some((c) => c.name === p.name) || !checkedList.some((c) => c.name === p.name));
    checkedList = now;
    if (again.length) {
      step = "typecheck";
      await typecheck(again);
      phase("typecheck", names(again));
    }
  }
} catch (e) {
  console.error(e.message);
  // Before the first step (uncommitted changes, nothing to land) it's the builder's to fix, not a failed land.
  if (step) logFailure(String(e.message ?? e));
  process.exit(1);
}
