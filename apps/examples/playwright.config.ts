import { defineConfig, devices } from "@playwright/test";

// The examples run against appOS's hosted sandbox (https://{key}.apps.auiusercontent.com), as a real site's would, so
// these tests need the network. By default the server is a production build of the gallery, without an AI key;
// BASE_URL tests a gallery that is already running (a deploy, or `wrangler dev`) instead.
const baseURL = process.env.BASE_URL ?? "http://127.0.0.1:10195";

export default defineConfig({
  testDir: "tests",
  timeout: 60_000,
  expect: { timeout: 20_000 },
  use: { baseURL },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: process.env.BASE_URL
    ? undefined
    : {
        command: "pnpm build && pnpm preview",
        url: baseURL,
        reuseExistingServer: !process.env.CI,
        timeout: 180_000,
        env: { ANTHROPIC_API_KEY: "" },
      },
});
