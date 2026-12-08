import { defineConfig } from "vitest/config";
import { backendReactShim } from "./apps/static-app.vite.ts";

// The tests import Harvest's and Blueprints' backends from their src/: "react" there is tap's react-shim, as in
// their build.
export default defineConfig({
  plugins: [backendReactShim()],
  test: {
    include: ["tests/unit/**/*.test.{ts,tsx}"],
    environment: "node",
    // Git in the tests, and in what they start, reads no config of the machine's, as on CI: a machine's global hooks
    // (TraceHub's run a node process on each commit) made one test's git ten times slower, and time out under load.
    env: { GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
  },
});
