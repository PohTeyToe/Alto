#!/usr/bin/env node
import { alto } from "../dist/appos.js";
import { fileURLToPath } from "node:url";
import { runCli } from "./run.js";

runCli(alto, fileURLToPath(new URL("..", import.meta.url)).replace(/\/$/, ""));
