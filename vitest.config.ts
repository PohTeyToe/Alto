// Under a coding agent, outside CI, this exits: agents don't run the tests (scripts/no-agent-tests.mjs).
import "./scripts/no-agent-tests.mjs";
import { defineConfig } from "vitest/config";
import { backendReactShim } from "./apps/static-app.vite.ts";
import { GIT_CONFIG_ENV } from "./tests/git.ts";

// The tests import Harvest's and Blueprints' backends from their src/: "react" there is tap's react-shim, as in
// their build.
export default defineConfig({
  plugins: [backendReactShim()],
  test: {
    include: ["tests/unit/**/*.test.{ts,tsx}"],
    environment: "node",
    env: GIT_CONFIG_ENV,
  },
});
