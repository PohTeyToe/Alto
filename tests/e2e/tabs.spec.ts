import { expect, test, type Page } from "@playwright/test";
import { BundleBuilder } from "wbn";
import { ACTIVE_FRAME, appFrame, closeActiveTab, dropFile, goHome, homeIcon, iconlessBundle, installByDrop } from "./helpers";

const SHOTS = process.env.APPOS_SHOTS_DIR;

/** A notes app: a textarea and a tall page, nothing saved to storage. */
function notesBundle() {
  const html = `<!doctype html><title>Notes</title><meta name="color-scheme" content="light dark">
<body style="margin:0;font:14px system-ui">
<textarea aria-label="Note" style="width:90%;height:120px;margin:16px"></textarea>
<div style="height:3000px"></div>
<script>window.__bootedAt = Math.random();</script>
</body>`;
  const b = new BundleBuilder("b2");
  b.addExchange("/", 200, { "content-type": "text/html; charset=utf-8" }, html);
  b.setPrimaryURL("/");
  return b.createBundle();
}

const tabs = (page: Page) => page.getByRole("tab");
const tab = (page: Page, name: string) => page.getByRole("tab").filter({ hasText: name });

async function open(page: Page, name: string) {
  await homeIcon(page, name).click();
  await expect(tab(page, name)).toHaveAttribute("aria-selected", "true");
}

test("opened apps become tabs that keep their state, close, and come back after a reload", async ({ page }) => {
  await page.goto("/");
  await dropFile(page, "notes.wbn", notesBundle());
  await expect(homeIcon(page, "Notes")).toBeVisible();
  await installByDrop(page);

  // Open Notes, type, scroll.
  await open(page, "Notes");
  const notes = appFrame(page);
  await notes.getByLabel("Note").fill("Typed before switching");
  const notesFrame = page.locator(`.app-pane iframe[title="Notes"]`);
  const handle = await (await notesFrame.elementHandle())!.contentFrame();
  await handle!.evaluate(() => window.scrollTo(0, 600));
  const booted = await handle!.evaluate(() => (window as unknown as { __bootedAt: number }).__bootedAt);

  // Open Todo from the home screen: two tabs, Todo selected.
  await goHome(page);
  await open(page, "Todo");
  await expect(tabs(page)).toHaveCount(2);
  await expect(appFrame(page).getByText("Drop a bundle into appOS")).toBeVisible();
  // Both apps' frames are alive; only one shows.
  await expect(page.locator(".app-pane iframe.app-frame")).toHaveCount(2);
  await expect(page.locator(`.app-pane.active iframe[title="Todo"]`)).toBeVisible();
  await expect(notesFrame).toBeHidden();

  // Back to Notes through its tab: same document, text and scroll intact.
  await tab(page, "Notes").getByRole("link").click();
  await expect(page).toHaveURL(/\/apps\/[\w-]+$/);
  await expect(appFrame(page).getByLabel("Note")).toHaveValue("Typed before switching");
  expect(await handle!.evaluate(() => (window as unknown as { __bootedAt: number }).__bootedAt)).toBe(booted);
  expect(await handle!.evaluate(() => window.scrollY)).toBe(600);

  // Docs and back: still alive.
  await page.getByRole("link", { name: "Docs", exact: true }).click();
  await expect(page.locator(".app-host")).not.toHaveClass(/active/);
  await tab(page, "Notes").getByRole("link").click();
  await expect(appFrame(page).getByLabel("Note")).toHaveValue("Typed before switching");

  // Reload: both tabs return, the apps reload (typed text is gone).
  await page.reload();
  await expect(tabs(page)).toHaveCount(2);
  await expect(tab(page, "Notes")).toHaveAttribute("aria-selected", "true");
  await expect(appFrame(page).getByLabel("Note")).toHaveValue("");

  // Close Notes: its tab and frame go, Todo is selected.
  await closeActiveTab(page);
  await expect(tabs(page)).toHaveCount(1);
  await expect(tab(page, "Todo")).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".app-pane iframe.app-frame")).toHaveCount(1);
  await expect(appFrame(page).getByText("Drop a bundle into appOS")).toBeVisible();

  // Closing the last tab goes home.
  await closeActiveTab(page);
  await expect(tabs(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/$/);
  await page.reload();
  await expect(tabs(page)).toHaveCount(0);
});

test("/apps/:id selects that tab; the system tabs stay separate", async ({ page }) => {
  await page.goto("/");
  await dropFile(page, "a.wbn", iconlessBundle("Alpha"));
  await dropFile(page, "b.wbn", iconlessBundle("Beta"));
  await expect(homeIcon(page, "Beta")).toBeVisible();
  await open(page, "Alpha");
  const alphaUrl = page.url();
  await goHome(page);
  await open(page, "Beta");
  await page.goto(alphaUrl);
  await expect(tab(page, "Alpha")).toHaveAttribute("aria-selected", "true");
  await expect(tab(page, "Beta")).toHaveAttribute("aria-selected", "false");
  // System tabs are their own nav, apart from the app tabs.
  await expect(page.getByRole("navigation", { name: "System" }).getByRole("link")).toHaveText(["Dashboard", "Dev", "Docs"]);
  await expect(page.getByRole("tablist", { name: "Open apps" }).getByRole("tab")).toHaveCount(2);
});

test("at most 8 tabs: opening a ninth closes the least recently used", async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto("/");
  const names = Array.from({ length: 9 }, (_, i) => `App ${i + 1}`);
  for (const name of names) await dropFile(page, `${name}.wbn`, iconlessBundle(name));
  await expect(homeIcon(page, "App 9")).toBeVisible();
  for (const name of names.slice(0, 8)) {
    await goHome(page);
    await open(page, name);
  }
  // Touch App 1 again, so App 2 is now the least recently used.
  await tab(page, "App 1").getByRole("link").click();
  await goHome(page);
  await open(page, "App 9");
  await expect(tabs(page)).toHaveCount(8);
  await expect(tab(page, "App 2")).toHaveCount(0);
  await expect(tab(page, "App 1")).toHaveCount(1);
  await expect(page.locator(".app-pane")).toHaveCount(8);
});

test("removing an app closes its tab", async ({ page }) => {
  await page.goto("/");
  await dropFile(page, "a.wbn", iconlessBundle("Gone"));
  await open(page, "Gone");
  await goHome(page);
  await homeIcon(page, "Gone").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Remove" }).click();
  await expect(tabs(page)).toHaveCount(0);
  await expect(page.locator(".app-pane")).toHaveCount(0);
});

test.describe("phone width", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("tabs scroll sideways; the header never overflows the page", async ({ page }) => {
    await page.goto("/");
    const names = ["Notes", "Weather", "Calendar", "Mail", "Photos"];
    for (const name of names) await dropFile(page, `${name}.wbn`, iconlessBundle(name));
    await expect(homeIcon(page, "Photos")).toBeVisible();
    for (const name of names) {
      await goHome(page);
      await open(page, name);
    }
    const sizes = await page.evaluate(() => {
      const header = document.querySelector(".header")!;
      const strip = document.querySelector(".app-tabs")!;
      return {
        page: document.documentElement.scrollWidth,
        viewport: innerWidth,
        header: header.getBoundingClientRect().right,
        strip: strip.scrollWidth,
        stripClient: strip.clientWidth,
      };
    });
    expect(sizes.page).toBeLessThanOrEqual(sizes.viewport);
    expect(sizes.header).toBeLessThanOrEqual(sizes.viewport);
    expect(sizes.strip).toBeGreaterThan(sizes.stripClient);
    // The selected tab was scrolled into view.
    await expect(tab(page, "Photos")).toBeInViewport();
    await expect(page.locator(ACTIVE_FRAME)).toBeVisible();
    const box = (await tab(page, "Photos").boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/tabs-phone.png` });
  });
});

test("desktop screenshot with tabs", async ({ page }) => {
  test.skip(!SHOTS, "set APPOS_SHOTS_DIR to save screenshots");
  await page.goto("/");
  await dropFile(page, "notes.wbn", notesBundle());
  await installByDrop(page);
  await open(page, "Notes");
  await goHome(page);
  await open(page, "Todo");
  await expect(appFrame(page).getByText("Drop a bundle into appOS")).toBeVisible();
  await page.waitForTimeout(3500); // let the install toast fade
  await page.screenshot({ path: `${SHOTS}/tabs-desktop.png` });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.screenshot({ path: `${SHOTS}/tabs-desktop-dark.png` });
});
