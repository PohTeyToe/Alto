import { expect, test } from "@playwright/test";
import { join } from "node:path";
import { homeTab, installByDrop, openApp } from "./helpers";

// The header: appOS's own tab (Home; on Home, its menu), then the app tabs.
// Screenshots go to SCREENSHOT_DIR (default test-results/screens).
const dir = process.env.SCREENSHOT_DIR ?? "test-results/screens";

test("appOS's tab goes Home; on Home it opens the menu", async ({ page }) => {
  await page.goto("/");
  await installByDrop(page);
  const tab = homeTab(page);
  const menu = page.getByRole("menu", { name: "appOS" });
  await expect(tab).toHaveAttribute("aria-haspopup", "menu");
  await expect(tab.locator("img")).toHaveAttribute("src", "/icons/icon.svg");

  // From an app tab: Home, no menu.
  await openApp(page, "Todo");
  await expect(tab).not.toHaveAttribute("aria-haspopup", "menu");
  await page.screenshot({ path: join(dir, "header-app-tab.png"), clip: { x: 0, y: 0, width: 1280, height: 48 } });
  await tab.click();
  await expect(page).toHaveURL(/\/$/);
  await expect(menu).toBeHidden();
  await page.screenshot({ path: join(dir, "header-home.png"), clip: { x: 0, y: 0, width: 1280, height: 48 } });

  // On Home: the menu. Manage accounts first (none here), Dev is there; Install appOS is not (not installable).
  await tab.click();
  await expect(menu).toBeVisible();
  await expect(menu.getByRole("menuitem")).toHaveText([/^Manage accounts/, "Settings", "Dev", "Open by URL…"]);
  await expect(menu.getByTestId("accounts-summary")).toHaveText("Not signed in");
  await expect(menu.getByTestId("appos-version")).toHaveText("appOS 0.0.1");
  await page.screenshot({ path: join(dir, "menu-desktop.png") });

  // Click outside closes; so does Escape, back on the tab.
  await page.mouse.click(640, 400);
  await expect(menu).toBeHidden();
  await tab.focus();
  await page.keyboard.press("Enter");
  await expect(menu.getByRole("menuitem", { name: "Manage accounts" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(tab).toBeFocused();

  // Space opens it too; Settings opens the Settings page.
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/settings$/);
  await expect(menu).toBeHidden();
  await tab.click();
  await expect(page).toHaveURL(/\/$/);
});

test("appOS's menu on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 });
  await page.goto("/");
  await homeTab(page).click();
  const menu = page.getByRole("menu", { name: "appOS" });
  await expect(menu).toBeVisible();
  const box = (await menu.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(8);
  expect(box.x + box.width).toBeLessThanOrEqual(390 - 8);
  await page.screenshot({ path: join(dir, "menu-phone.png") });
});

test("a share link's sheet is centred, desktop and phone", async ({ page }) => {
  // No cloud on the dev server: the link fails, in the same centred box.
  for (const viewport of [{ width: 1280, height: 720 }, { width: 390, height: 760 }]) {
    await page.setViewportSize(viewport);
    await page.goto("/a/not-an-app/room");
    const main = (await page.locator("main").boundingBox())!;
    const box = (await page.getByRole("alert").boundingBox())!;
    expect(Math.abs(box.width - main.width)).toBeLessThan(2);
    const text = (await page.getByRole("heading", { name: "Can't open this link" }).boundingBox())!;
    expect(Math.abs(text.x + text.width / 2 - viewport.width / 2)).toBeLessThan(4);
  }
});
