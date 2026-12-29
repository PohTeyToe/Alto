#!/usr/bin/env node
// pnpm land: puts this worktree's commits on main. Run it from a builder's worktree, with everything committed.
// pnpm land --run <agent id> gives each landed commit a `Run: <id>` trailer; --undo "<why>" lets a landing take back
// another's work on main, which it otherwise stops. How a land goes is packages/land (the Board lands with it too).
// Alto's land checks one thing: when a landing changes what the shell is built from, it builds the shell and opens an
// app's tab in it (scripts/checks/check-shell-load.mjs), and stops when the page throws: about 6 s, before the landing's
// turn. What the shell is built from is the last deployed build's own word (scripts/build/reads.ts: its modules, and the
// files and folders its plugins read), which the deploy runner keeps (GET /reads): a file on it, or one directly in a
// folder on it. A file new since then counts through the one that imports it, which is on the list and changed too.
// The list is the deployed commit's, and main may be ahead of it: when what main gained since changes the list's own
// files, the list may be behind, and the landing is checked.
// No list to ask (no runner here, or one from before it kept it): every landing builds and opens the shell.
// Nothing else: no typecheck (Simon, Dec 12), since a build error is caught when the release builds (the app release
// job, the deploy runner). The pre-push hook runs its own checks. `pnpm typecheck` is there to run by hand;
// apps/examples has its own.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname } from "node:path";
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
  checks: {
    step: "shell",
    readers: () => undefined,
    affected(changed) {
      const why = !reads ? "no list of what it is built from: every landing is checked" : changed.some(onList) ? undefined : listBehind() ? "main changed the shell since the list was made" : null;
      return { list: why === null ? [] : [{ name: "the shell" }], ...(why && { why }) };
    },
    names: (list) => (list.length ? "an app's tab opens in the built shell" : "the landing changes nothing the shell is built from"),
    async run(list) {
      if (!list.length) return;
      if (!existsSync("node_modules/.modules.yaml")) throw new Error("land: this landing changes what the shell is built from, so the shell is built and opened first: pnpm install, then pnpm land again.");
      try {
        execFileSync("pnpm", ["dashboard:build:shell"], { stdio: ["ignore", "pipe", "pipe"], encoding: "utf8" });
      } catch (e) {
        throw new Error(`land: the shell doesn't build:\n${`${e.stdout ?? ""}${e.stderr ?? e.message}`.trim().split("\n").slice(-15).join("\n")}`);
      }
      const { checkShellLoad } = await import("./checks/check-shell-load.mjs");
      const { problems, unreachable } = await checkShellLoad();
      if (problems.length) throw new Error(`land: the built shell doesn't open an app's tab; nothing was pushed:\n${problems.map((p) => `  ${p}`).join("\n")}`);
      if (unreachable) console.log(`land: note: the shell wasn't opened: ${unreachable}`);
    },
  },
});
