import { expect, test, type Page } from "@playwright/test";
import { join } from "node:path";
import { dropFile, iconlessBundle, installByDrop, homeIcon } from "./helpers";

// Mid-drag screenshots go to SCREENSHOT_DIR (default test-results/screens).
const dir = process.env.SCREENSHOT_DIR ?? "test-results/screens";

/** Installs Todo plus iconless apps, in that order. */
async function installApps(page: Page, names = ["Notes", "Weather", "Mail"]) {
  await page.goto("/");
  await installByDrop(page);
  for (const name of names) {
    await dropFile(page, `${name.toLowerCase()}.wbn`, iconlessBundle(name));
    await expect(icon(page, name)).toBeVisible();
  }
  await expect(page.getByRole("status")).toHaveCount(0, { timeout: 8000 });
}

const icon = (page: Page, name: string) => homeIcon(page, name);
const labels = (page: Page) => page.locator(".app-grid .app-label").allTextContents();

async function center(page: Page, name: string) {
  const box = (await icon(page, name).boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Waits for a drop to settle and the new order to render. */
async function settled(page: Page) {
  await expect(page.locator(".app-grid.reordering")).toHaveCount(0);
}

test.describe("desktop", () => {
  test.use({ viewport: { width: 1100, height: 640 } });

  test("drag with the mouse reorders, and the order survives reload", async ({ page }) => {
    await installApps(page);
    expect(await labels(page)).toEqual(["Todo", "Notes", "Weather", "Mail"]);

    const from = await center(page, "Mail");
    const to = await center(page, "Todo");
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x + 20, to.y, { steps: 12 });

    // Mid-drag: the icon is lifted, the others have slid along, and the
    // install overlay is nowhere.
    await expect(page.locator(".app-grid.reordering")).toHaveCount(1);
    await expect(page.locator("li.is-dragging")).toHaveAttribute("data-id", /.+/);
    await expect(page.locator(".drop-overlay")).toHaveCount(0);
    await page.waitForTimeout(250); // let the slide finish for the screenshot
    const todoShift = await page
      .locator("li", { has: page.getByRole("link", { name: "Todo", exact: true }) })
      .evaluate((li) => li.style.transform);
    expect(todoShift).toMatch(/^translate\(\d/);
    await page.screenshot({ path: join(dir, "reorder-desktop-mid-drag.png") });

    await page.mouse.up();
    await settled(page);
    expect(await labels(page)).toEqual(["Mail", "Todo", "Notes", "Weather"]);
    // Dropping does not open the app.
    await expect(page).toHaveURL(/\/$/);

    await page.reload();
    await expect(icon(page, "Mail")).toBeVisible();
    expect(await labels(page)).toEqual(["Mail", "Todo", "Notes", "Weather"]);

    // New installs go at the end.
    await dropFile(page, "photos.wbn", iconlessBundle("Photos"));
    await expect(icon(page, "Photos")).toBeVisible();
    expect(await labels(page)).toEqual(["Mail", "Todo", "Notes", "Weather", "Photos"]);
  });

  test("a click without dragging still opens the app", async ({ page }) => {
    await installApps(page, ["Notes"]);
    await icon(page, "Notes").click();
    await expect(page).toHaveURL(/\/apps\/[\w-]+$/);
  });

  test("dropping a file still shows the install overlay", async ({ page }) => {
    await installApps(page, []);
    await page.evaluate(() => {
      const dt = new DataTransfer();
      dt.items.add(new File(["x"], "x.wbn"));
      window.dispatchEvent(new DragEvent("dragenter", { bubbles: true, dataTransfer: dt }));
    });
    await expect(page.locator(".drop-overlay")).toBeVisible();
  });

  test("Move in the menu reorders with the keyboard", async ({ page }) => {
    await installApps(page);
    await icon(page, "Todo").click({ button: "right" });
    await expect(page.getByRole("menu").getByRole("menuitem")).toHaveText([
      "New",
      "Files",
      "App info",
      "Download",
      "Move",
      "Move to folder",
      "Remove",
    ]);
    await page.getByRole("menuitem", { name: "Move", exact: true }).click();
    await expect(icon(page, "Todo")).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await expect(icon(page, "Todo")).toBeFocused();
    await page.keyboard.press("Enter");
    expect(await labels(page)).toEqual(["Notes", "Weather", "Todo", "Mail"]);
    await expect(page).toHaveURL(/\/$/);

    // Escape puts it back.
    await icon(page, "Mail").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Move", exact: true }).click();
    await page.keyboard.press("ArrowLeft");
    expect(await labels(page)).toEqual(["Notes", "Weather", "Mail", "Todo"]);
    await page.keyboard.press("Escape");
    expect(await labels(page)).toEqual(["Notes", "Weather", "Todo", "Mail"]);

    await page.reload();
    await expect(icon(page, "Todo")).toBeVisible();
    expect(await labels(page)).toEqual(["Notes", "Weather", "Todo", "Mail"]);
  });
});

test.describe("touch", () => {
  test.use({ viewport: { width: 390, height: 760 }, hasTouch: true, isMobile: true });

  /** Raw touch input through CDP, so the browser runs its real gesture logic. */
  async function touch(page: Page) {
    const cdp = await page.context().newCDPSession(page);
    const send = (
      type: "touchStart" | "touchMove" | "touchEnd",
      points: { x: number; y: number }[],
    ) =>
      cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points });
    return {
      start: (p: { x: number; y: number }) => send("touchStart", [p]),
      async moveTo(from: { x: number; y: number }, to: { x: number; y: number }, steps = 12) {
        for (let i = 1; i <= steps; i++) {
          await send("touchMove", [
            { x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps },
          ]);
        }
      },
      end: () => send("touchEnd", []),
    };
  }

  test("press, hold and drag reorders, and the order survives reload", async ({ page }) => {
    await installApps(page);
    const t = await touch(page);
    const from = await center(page, "Todo");
    const to = await center(page, "Weather");

    await t.start(from);
    await page.waitForTimeout(550);
    // Held still: the icon is up and its menu is showing.
    await expect(page.locator("li.is-lifted")).toHaveCount(1);
    await expect(page.getByRole("menu")).toBeVisible();

    await t.moveTo(from, { x: to.x + 10, y: to.y });
    await expect(page.getByRole("menu")).toHaveCount(0);
    await expect(page.locator(".app-grid.reordering")).toHaveCount(1);
    await expect(page.locator(".drop-overlay")).toHaveCount(0);
    await page.waitForTimeout(250);
    await page.screenshot({ path: join(dir, "reorder-phone-mid-drag.png") });
    // The page did not scroll under the finger.
    expect(await page.evaluate(() => scrollY)).toBe(0);

    await t.end();
    await settled(page);
    expect(await labels(page)).toEqual(["Notes", "Weather", "Todo", "Mail"]);
    await expect(page).toHaveURL(/\/$/);

    await page.reload();
    await expect(icon(page, "Todo")).toBeVisible();
    expect(await labels(page)).toEqual(["Notes", "Weather", "Todo", "Mail"]);
  });

  test("a long press without moving opens the menu", async ({ page }) => {
    await installApps(page, ["Notes"]);
    const t = await touch(page);
    const at = await center(page, "Notes");
    await t.start(at);
    await page.waitForTimeout(600);
    await t.end();
    await expect(page.getByRole("menu").getByRole("menuitem")).toHaveText([
      "New",
      "Files",
      "App info",
      "Download",
      "Move",
      "Move to folder",
      "Remove",
    ]);
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator("li.is-lifted")).toHaveCount(0);
    expect(await labels(page)).toEqual(["Todo", "Notes"]);
  });

  test("a quick drag before the hold does not reorder", async ({ page }) => {
    await installApps(page);
    const t = await touch(page);
    const from = await center(page, "Todo");
    const to = await center(page, "Weather");
    await t.start(from);
    await t.moveTo(from, to, 6);
    await t.end();
    await expect(page.locator(".app-grid.reordering")).toHaveCount(0);
    expect(await labels(page)).toEqual(["Todo", "Notes", "Weather", "Mail"]);
  });

  test("a tap opens the app", async ({ page }) => {
    await installApps(page, ["Notes"]);
    const at = await center(page, "Notes");
    await page.touchscreen.tap(at.x, at.y);
    await expect(page).toHaveURL(/\/apps\/[\w-]+$/);
  });
});
