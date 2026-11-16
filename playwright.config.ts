import { defineConfig, devices } from "@playwright/test";

// Expects the dashboard on :10031 and the sandbox on :10032. Running servers
// are reused; otherwise Playwright starts them for the run.
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 30_000,
  use: { baseURL: "http://localhost:10031", ...devices["Desktop Chrome"] },
  webServer: [
    { command: "pnpm dev", url: "http://localhost:10031", reuseExistingServer: true },
    {
      command: "pnpm sandbox",
      url: "http://localhost:10032/__appos/boot.html",
      reuseExistingServer: true,
    },
  ],
});
