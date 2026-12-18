#!/usr/bin/env node
// `alto` in this checkout (`pnpm alto …`, `node scripts/appos.mjs …`, package.json's bin): the appOS CLI,
// packages/cli, run from source, so a change to it runs at once. Its developer commands (push, dev, publish and
// the rest) are packages/cli/dev/commands.mjs.
import { fileURLToPath } from "node:url";
import { alto } from "../packages/cli/src/appos.ts";
import { runCli } from "../packages/cli/bin/run.js";

runCli(alto, fileURLToPath(new URL("../packages/cli", import.meta.url)).replace(/\/$/, ""));
