#!/usr/bin/env node
// pnpm land: puts this worktree's commits on main. Run it from a builder's worktree, with everything committed.
// pnpm land --run <agent id> gives each landed commit a `Run: <id>` trailer; --undo "<why>" lets a landing take back
// another's work on main, which it otherwise stops. How a land goes is packages/land (the Board lands with it too).
// Alto's land checks nothing else: no typecheck (Simon, Dec 12), since a build error is caught when the release builds
// (the app release job, the deploy runner). The pre-push hook (scripts/pre-push.sh) runs its own checks.
// `pnpm typecheck` is there to run by hand; apps/examples has its own.
import { land } from "../packages/land/land.mjs";

await land({ name: "Alto" });
