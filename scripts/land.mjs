#!/usr/bin/env node
// pnpm land: puts this worktree's commits on main. Run it from a builder's worktree, with everything committed.
// pnpm land --run <agent id> gives each landed commit a `Run: <id>` trailer; --undo "<why>" lets a landing take back
// another's work on main, which it otherwise stops. How a land goes is packages/land (the Board lands with it too).
// Alto's land checks one thing: a landing that changes what the shell is built from builds it and opens an app's tab in
// it (scripts/checks/check-shell-load.mjs), and stops when the page throws; about 6 s, before the landing's turn.
// Nothing else: no typecheck (Simon, Dec 12), since a build error is caught when the release builds (the app release
// job, the deploy runner). The pre-push hook runs its own checks. `pnpm typecheck` is there to run by hand;
// apps/examples has its own.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { land } from "../packages/land/land.mjs";

/** What the shell's page is built from. */
const SHELL = /^(workers\/dashboard\/(src|app)\/|workers\/dashboard\/(index\.html|vite\.config\.ts|startup\.ts)$|packages\/(shell|ui|sdk|protocol|app-bundle)\/|scripts\/build\/)/;

await land({
  name: "Alto",
  checks: {
    step: "shell",
    readers: () => undefined,
    affected: (changed) => ({ list: changed.some((file) => SHELL.test(file)) ? [{ name: "the shell" }] : [] }),
    names: (list) => (list.length ? "an app's tab opens in the built shell" : "the shell isn't changed"),
    async run(list) {
      if (!list.length) return;
      if (!existsSync("node_modules/.modules.yaml")) throw new Error("land: this landing changes the shell, which is built and opened first: pnpm install, then pnpm land again.");
      try {
        execFileSync("pnpm", ["dashboard:build:shell"], { stdio: ["ignore", "pipe", "pipe"], encoding: "utf8" });
      } catch (e) {
        throw new Error(`land: the shell doesn't build:\n${`${e.stdout ?? ""}${e.stderr ?? ""}`.trim().split("\n").slice(-15).join("\n")}`);
      }
      const { checkShellLoad } = await import("./checks/check-shell-load.mjs");
      const { problems, unreachable } = await checkShellLoad();
      if (problems.length) throw new Error(`land: the built shell doesn't open an app's tab; nothing was pushed:\n${problems.map((p) => `  ${p}`).join("\n")}`);
      if (unreachable) console.log(`land: note: the shell wasn't opened: ${unreachable}`);
    },
  },
});
