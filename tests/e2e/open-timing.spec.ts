import { test } from "@playwright/test";
import { resolve } from "node:path";
import { installByDrop } from "./helpers";
import { installTimingProbes, median, timeOpen } from "./timing";

// Measures click-to-app-ready for an installed app. Uses only markup shared
// with older builds, so it can also run against a checkout of an earlier
// commit: TIMING_BASE_URL=http://localhost:10041 playwright test open-timing
const baseURL = process.env.TIMING_BASE_URL ?? "http://localhost:10031";
const bundle = resolve(import.meta.dirname, "../../examples/todo.wbn");
const RUNS = 9;

test("click-to-ready timings for an installed app", async ({ page }) => {
  await installTimingProbes(page);
  await page.goto(baseURL);
  // Older builds had a file input and opened the app on install; newer ones
  // install by drop and stay on the home screen.
  const input = page.getByTestId("file-input");
  if (await input.count()) {
    await input.setInputFiles(bundle);
  } else {
    await installByDrop(page);
    await page.getByRole("link", { name: "Todo", exact: true }).click();
  }
  await page.frameLocator("iframe.app-frame").getByRole("button", { name: "Add" }).waitFor();

  const reopen: number[] = [];
  for (let i = 0; i < RUNS; i++) {
    await page.getByRole("link", { name: "← Apps" }).click();
    reopen.push(await timeOpen(page, "Todo"));
  }
  const cold: number[] = [];
  for (let i = 0; i < RUNS; i++) {
    await page.goto(baseURL);
    cold.push(await timeOpen(page, "Todo"));
  }
  console.log(
    `OPEN-TIMING ${baseURL} reopen median ${median(reopen)} ms [${reopen.join(", ")}]; ` +
      `cold median ${median(cold)} ms [${cold.join(", ")}]`,
  );
});
