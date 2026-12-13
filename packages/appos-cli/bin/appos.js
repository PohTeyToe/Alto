#!/usr/bin/env node
import { appos } from "../dist/appos.js";
import { fileURLToPath } from "node:url";
import { crashText, logFailure } from "./failure-log.js";

// A reader that stops early (`appos board tasks | head`) is not an error.
process.stdout.on("error", (error) => {
  if (error.code === "EPIPE") process.exit(0);
  throw error;
});

// A failed command (exit 1) or a crash goes in the machine's failure log too (failure-log.js); a usage error (2) doesn't.
const argv = process.argv.slice(2);
appos(argv).then(
  (code) => {
    if (code === 1) logFailure("appos", argv, "exit 1");
    process.exitCode = code;
  },
  (error) => {
    logFailure("appos", argv, crashText(error, fileURLToPath(new URL("..", import.meta.url)).replace(/\/$/, "")));
    throw error;
  },
);
