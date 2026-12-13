#!/usr/bin/env node
// pnpm land: puts this worktree's commits on main. Run it from a builder's worktree, with everything committed.
//   1. fetch main, and rebase onto it (a conflict stops it, naming the files; the rebase is left for you to finish).
//      With a run id (APPOS_RUN, or pnpm land --run <id>: the builder's agent id), each commit being landed gets a
//      `Run: <id>` trailer, so a review finding about it reaches the builder that made it. Without one, none.
//   2. typecheck what the branch's commits can break (scripts/typecheck-changed.mjs), and install first when the lockfile moved
//   3. push HEAD to main. Main having moved meanwhile: fetch, rebase and push again, up to 5 times, typechecking again
//      only when what came in touches what was checked
// It never stashes, force-pushes or skips the pre-push hook. The hook (scripts/pre-push.sh) still runs its other
// checks; it leaves out the typecheck of a commit this script just typechecked (APPOS_LAND_TYPECHECKED).
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { affected, changedFiles, exec, names, readers, TSC, typecheck } from "./typecheck-changed.mjs";

const TRIES = 5;
const argv = process.argv.slice(2).filter((a) => a !== "--");
const flag = argv[0] === "--run" && argv.length === 2 ? argv[1] : argv.length === 1 && argv[0].startsWith("--run=") ? argv[0].slice(6) : undefined;
if (argv.length && flag === undefined) {
  console.error("usage: pnpm land [--run <agent id>]   (or APPOS_RUN=<agent id>)");
  process.exit(1);
}
const RUN = flag ?? (process.env.APPOS_RUN || undefined);
if (RUN !== undefined && !/^[\w.-]{1,100}$/.test(RUN)) {
  console.error(`land: --run takes an agent id (letters, digits, ., _ and -), not ${JSON.stringify(RUN)}.`);
  process.exit(1);
}
const ROOT = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
process.chdir(ROOT);

async function git(args, env, input) {
  if (input !== undefined) return execFileSync("git", args, { encoding: "utf8", input, env: { ...process.env, ...env } });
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

/** Rebases onto origin/main. A conflict stops land with the rebase left in progress. */
async function rebase(onto) {
  const r = await exec("git", ["rebase", "-q", onto]);
  if (r.code === 0) return;
  const conflicted = (await exec("git", ["diff", "--name-only", "--diff-filter=U"])).stdout.split("\n").filter(Boolean);
  if (!conflicted.length) throw new Error(`git rebase failed:\n${r.out.trim()}`);
  throw new Error(
    `land: rebasing onto main conflicts in:\n${conflicted.map((f) => `  ${f}`).join("\n")}\n` +
      "Resolve them, git add them and git rebase --continue, then pnpm land again (or git rebase --abort).",
  );
}

/**
 * Each commit after `base` (the ones being landed, never main's) gets the `Run: <id>` trailer when it has no Run
 * trailer yet: the commits are written again with git's plumbing (same tree, author and dates; no hooks run) and the
 * branch moved to the new tip. The working tree and index don't change.
 */
async function addRunTrailer(base, run) {
  const commits = (await git(["rev-list", "--reverse", "--topo-order", `${base}..HEAD`])).split("\n").filter(Boolean);
  const head = commits.at(-1);
  const map = new Map();
  for (const c of commits) {
    const [tree, parents, an, ae, ad, cn, ce, cd] = (await git(["log", "-1", "--format=%T%n%P%n%an%n%ae%n%ad%n%cn%n%ce%n%cd", "--date=raw", c])).split("\n");
    const raw = await git(["cat-file", "commit", c]);
    const message = raw.slice(raw.indexOf("\n\n") + 2);
    const has = (await git(["log", "-1", "--format=%(trailers:key=Run,valueonly)", c])).trim() !== "";
    const old = parents.split(" ").filter(Boolean);
    const newParents = old.map((p) => map.get(p) ?? p);
    if (has && newParents.every((p, i) => p === old[i])) {
      map.set(c, c);
      continue;
    }
    const text = has ? message : await git(["interpret-trailers", "--if-exists", "doNothing", "--trailer", `Run: ${run}`], undefined, message);
    const env = { GIT_AUTHOR_NAME: an, GIT_AUTHOR_EMAIL: ae, GIT_AUTHOR_DATE: ad, GIT_COMMITTER_NAME: cn, GIT_COMMITTER_EMAIL: ce, GIT_COMMITTER_DATE: cd };
    map.set(c, (await git(["commit-tree", tree, ...newParents.flatMap((p) => ["-p", p])], env, text)).trim());
  }
  if (head && map.get(head) !== head) await git(["update-ref", "-m", "land: Run trailer", "HEAD", map.get(head), head]);
}

/** pnpm install, when the lockfile changed between two commits. */
async function installIfMoved(from, to) {
  if (!(await changedFiles(from, to)).includes("pnpm-lock.yaml")) return;
  const r = await exec("pnpm", ["install", "--frozen-lockfile", "--prefer-offline"]);
  if (r.code !== 0) throw new Error(`pnpm install failed:\n${r.out.trim()}`);
  phase("install", "the lockfile moved");
}

/** Pushes HEAD to main: "landed", "moved" (main moved first: try again), or throws. */
async function push(checked) {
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
  let main = await fetchMain();
  phase("fetch", main.slice(0, 8));
  if ((await git(["rev-list", "--count", `${main}..HEAD`])).trim() === "0") throw new Error("land: nothing to land; HEAD is on main already.");
  await rebase(main);
  phase("rebase", `${(await git(["rev-list", "--count", `${main}..HEAD`])).trim()} commit(s) onto main`);
  if (RUN) {
    await addRunTrailer(main, RUN);
    phase("trailer", `Run: ${RUN}`);
  }
  await installIfMoved(start, "HEAD");

  const first = await affected(await changedFiles(main, "HEAD"));
  let checkedList = first.list;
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
      await typecheck(again);
      phase("typecheck", names(again));
    }
  }
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
