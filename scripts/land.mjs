#!/usr/bin/env node
// pnpm land: puts this worktree's commits on main. Run it from a builder's worktree, with everything committed.
// pnpm land --run <agent id> gives each landed commit a `Run: <id>` trailer. How a land goes is packages/appos-land
// (the Board lands with it too); appOS's check is the typecheck of what the commits can break
// (scripts/typecheck-changed.mjs), which the pre-push hook (scripts/pre-push.sh) then leaves out.
import { existsSync } from "node:fs";
import { land } from "../packages/appos-land/land.mjs";
import { affected, names, readers, TSC, typecheck } from "./typecheck-changed.mjs";

await land({
  name: "appOS",
  checks: {
    step: "typecheck",
    ready: () => (existsSync(TSC) ? undefined : "no node_modules here; pnpm install first."),
    readers,
    affected,
    run: typecheck,
    names,
  },
});
