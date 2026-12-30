#!/usr/bin/env node
// `pnpm alto …` runs this checkout's CLI from source so changes take effect at once.
// devCommand handles the developer commands (push, dev, publish and the rest).
import { fileURLToPath } from "node:url";
import { alto } from "../packages/cli/src/alto.ts";
import { runCli } from "../packages/cli/bin/run.js";

runCli(alto, fileURLToPath(new URL("../packages/cli", import.meta.url)).replace(/\/$/, ""));
