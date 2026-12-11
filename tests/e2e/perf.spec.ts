import { expect, test } from "@playwright/test";
import { installByDrop, openApp, appFrame, activeTab, homeIcon, goHome, closeActiveTab, clickApp } from "./helpers";
import { installTimingProbes, median, timeOpen } from "./timing";

// Click-to-ready before fast reopen (commit 31b4815), measured in-browser on
// the Mac mini with tests/e2e/open-timing.spec.ts: reopen 42 ms, cold open of
// an installed app after a page reload 38 ms (medians of 9). Machine speed
// varies, so the hard checks below are about the work skipped; the timing
// bound is only a regression guard.
const GUARD_MS = 150;

test("first open transfers the bundle; reopens skip the boot page", async ({ page }) => {
  await installTimingProbes(page);
  const bootRequests: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/__appos/boot.html")) bootRequests.push(r.url());
  });

  await page.goto("/");
  await installByDrop(page);
  const first = await timeOpen(page, "Todo");
  const source = activeTab(page);
  await expect(source).toHaveAttribute("data-open-path", "boot-transfer");
  const firstInternal = Number(await source.getAttribute("data-open-ms"));
  await expect(source).toHaveAttribute("title", /Opened in \d+ ms \(boot-transfer\)/);
  // The app's boot page, after its move to its salted origin (src/lib/origins.ts): one on each origin it had, and the
  // keep origin's, once.
  const origin = (await source.getAttribute("data-sandbox-origin"))!;
  expect(bootRequests.filter((u) => u.startsWith(origin))).toHaveLength(2);
  const firstBoots = bootRequests.length;

  const reopen: number[] = [];
  for (let i = 0; i < 5; i++) {
    // Tabs keep apps alive; close it so the reopen starts a fresh frame.
    await closeActiveTab(page);
    reopen.push(await timeOpen(page, "Todo"));
    await expect(source).toHaveAttribute("data-open-path", "direct");
  }
  const cold: number[] = [];
  for (let i = 0; i < 5; i++) {
    await closeActiveTab(page);
    await page.goto("/");
    cold.push(await timeOpen(page, "Todo"));
    await expect(source).toHaveAttribute("data-open-path", "direct");
  }

  // No boot page, no handshake, no transfer after the first open.
  expect(bootRequests).toHaveLength(firstBoots);
  console.log(
    `TIMINGS first open ${first} ms (internal mark ${firstInternal} ms); reopen median ${median(reopen)} ms; ` +
      `cold installed median ${median(cold)} ms`,
  );
  expect(median(cold)).toBeLessThan(GUARD_MS);
});

test("the service worker serves the boot page from its cache", async ({ page }) => {
  await page.goto("/");
  await installByDrop(page);
  await openApp(page);
  const source = activeTab(page);
  await expect(source).toHaveAttribute("data-open-path", "boot-transfer");
  const origin = (await source.getAttribute("data-sandbox-origin"))!;

  const app = page.frames().find((f) => f.url().startsWith(origin))!;
  const cached = await app.evaluate(async () => {
    const cache = await caches.open("appos-boot");
    return (await cache.keys()).map((r) => new URL(r.url).pathname).sort();
  });
  expect(cached).toContain("/__appos/boot.html");
  expect(cached.some((p) => /^\/__appos\/assets\/boot-.*\.js$/.test(p))).toBe(true);

  // A boot page load inside the sandbox is answered by the service worker.
  const served = await app.evaluate(async () => {
    const res = await fetch("/__appos/boot.html");
    return { ok: res.ok, type: res.headers.get("content-type") };
  });
  expect(served.ok).toBe(true);
});

test("a direct open falls back to booting when the sandbox lost the app", async ({ page }) => {
  await page.goto("/");
  await installByDrop(page);
  await openApp(page);
  const source = activeTab(page);
  await expect(source).toHaveAttribute("data-open-path", "boot-transfer");
  const origin = (await source.getAttribute("data-sandbox-origin"))!;

  // Wipe the sandbox origin's storage and service worker from inside the
  // frame, since storage is partitioned under the dashboard's site.
  const appDoc = page.frames().find((f) => f.url().startsWith(origin))!;
  await appDoc.evaluate(async () => {
    for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
    await new Promise((res, rej) => {
      const del = indexedDB.deleteDatabase("appos-sandbox");
      del.onsuccess = res;
      del.onerror = rej;
    });
  });

  await page.goto("/");
  await clickApp(page, "Todo");
  await expect(appFrame(page).getByRole("button", { name: "Add" })).toBeVisible();
  await expect(source).toHaveAttribute("data-open-path", "boot-transfer");
});
