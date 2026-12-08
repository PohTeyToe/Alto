// A plain Next.js app (examples/next-hello), built with appOS's adapter and
// packed, runs as an appOS app: its prerendered page hydrates, a client
// component works, a public/ file is served, and its route handler runs in
// the app's origin, where `streamText({ model: "openai/gpt-5" })` goes to the
// shell's AI service (here the embedding page's fake one). docs/nextjs.md.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { SANDBOX_PORT } from "./helpers";

// Made in beforeAll, not when the file loads: Playwright loads it in the runner too, where no afterAll runs.
let dir: string;
let wbn: string;
test.afterAll(() => rmSync(dir, { recursive: true, force: true }));

test.beforeAll(() => {
  test.setTimeout(180_000);
  dir = mkdtempSync(join(tmpdir(), "appos-next-"));
  wbn = join(dir, "next-hello.wbn");
  execFileSync(process.execPath, ["scripts/appos.mjs", "pack", "examples/next-hello", "--out", wbn], {
    stdio: "pipe",
    env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1" },
  });
});

test("a Next.js app runs in appOS, its route handler's model call served by the shell", async ({ page }) => {
  await page.route("**/__test/next-hello.wbn", (route) => route.fulfill({ body: readFileSync(wbn) }));
  const params = new URLSearchParams({ src: "/__test/next-hello.wbn", sandbox: `http://{key}.localhost:${SANDBOX_PORT}` });
  await page.goto(`/tests/e2e/embed/index.html?${params}`);
  const frame = page.frameLocator("iframe");
  await expect(frame.getByRole("heading", { name: "Next Hello" })).toBeVisible();
  // public/ ships as is.
  const app = page.frames().find((f) => f !== page.mainFrame())!;
  expect(await app.evaluate(async () => (await fetch("/hello.txt")).text())).toBe("Hello from next-hello's public/ folder.\n");
  // Hydrated: the client component's state works.
  await frame.getByRole("button", { name: "Clicked 0 times" }).click();
  await expect(frame.getByRole("button", { name: "Clicked 1 times" })).toBeVisible();
  // POST /api/hello runs the route handler; its model string reaches the shell.
  await frame.getByRole("button", { name: "Ask" }).click();
  await expect(frame.getByTestId("answer")).toHaveText("fake reply to Say hello in five words.");
  expect(await page.evaluate(() => (window as unknown as { aiCalls: unknown[] }).aiCalls)).toEqual([
    { model: "openai/gpt-5", text: "Say hello in five words." },
  ]);
});
