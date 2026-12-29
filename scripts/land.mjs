#!/usr/bin/env node
// pnpm land: puts this worktree's commits on main. Run it from a builder's worktree, with everything committed.
// pnpm land --run <agent id> gives each landed commit a `Run: <id>` trailer; --undo "<why>" lets a landing take back
// another's work on main, which it otherwise stops. How a land goes is packages/land (the Board lands with it too).
// Nothing is checked before the push. After one that changed what the shell is built from, the landed commit's shell is
// built and an app's tab opened in it (scripts/checks/check-landed-shell.mjs), apart from the landing, which doesn't wait
// for it (Simon, Dec 29: such a check is a health check, not a gate). A tab that doesn't open is said in this terminal, if
// it is one, and in the health check's log. What the shell is built from is the last deployed build's own word (scripts/build/reads.ts: its modules, and the
// files and folders its plugins read), which the deploy runner keeps (GET /reads): a file on it, or one directly in a
// folder on it. A file new since then counts through the one that imports it, which is on the list and changed too.
// The list is the deployed commit's, and main may be ahead of it: when what main gained since changes the list's own
// files, the list may be behind, and the shell is checked.
// No list to ask (no runner here, or one from before it kept it): the shell is checked after every landing.
// No typecheck (Simon, Dec 12), since a build error is caught when the release builds (the app release
// job, the deploy runner). The pre-push hook runs its own checks. `pnpm typecheck` is there to run by hand;
// apps/examples has its own.
import { execFileSync, spawn } from "node:child_process";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { land } from "../packages/land/land.mjs";

/** What the deployed shell's build read, as paths in the repository (a folder ends in "/"), and its commit; undefined when nobody says. */
const deployed = await fetch(`${process.env.ALTO_DEPLOY_RUNNER_URL ?? "http://127.0.0.1:47870"}/reads`, { signal: AbortSignal.timeout(2000) })
  .then(async (res) => (res.ok ? await res.json() : undefined))
  .catch(() => undefined);
const reads = deployed && new Set(deployed.files);
const onList = (file) => reads.has(file) || reads.has(`${dirname(file)}/`);
/** Whether main, as land fetched it, changed a file of the list since the commit the list is of; so too when that can't be told. */
function listBehind() {
  try {
    return execFileSync("git", ["diff", "--name-only", "-z", "--no-renames", deployed.sha, "refs/remotes/origin/main"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).split("\0").filter(Boolean).some(onList);
  } catch {
    return true;
  }
}

await land({
  name: "Alto",
  landed({ base, sha, run, files }) {
    const why = !reads ? "nobody says what it is built from, so every landing is checked" : files.some(onList) ? undefined : listBehind() ? "main changed the shell since the list was made" : null;
    if (why === null) return;
    const terminal = process.stderr.isTTY;
    console.log(`land: an app's tab is opened in the shell of ${sha.slice(0, 9)} now${why ? ` (${why})` : ""}. Nothing waits for it: if it doesn't open, that is said ${terminal ? "here and " : ""}in ~/.alto-deploy-runner/logs/health/health.log, which nomOS reads.`);
    // A process group of its own, with the terminal as its fd 3 alone: it outlives this one, and the terminal (Node doesn't
    // start on one that is gone). Never a pipe: its reader (`pnpm land | tail`) would wait for the check's end.
    spawn(process.execPath, [fileURLToPath(new URL("./checks/check-landed-shell.mjs", import.meta.url)), base, sha, ...(run ? [run] : [])], { detached: true, stdio: ["ignore", "ignore", "ignore", terminal ? 2 : "ignore"], env: { ...process.env, LANDER_FD: "3" } }).unref();
  },
});
