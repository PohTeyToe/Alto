import { expect, test, type Locator, type Page } from "@playwright/test";
import { openMenu } from "./helpers";
import { mockBridge } from "./desktop-mock";

// The built-in Terminal and Browser move and resize like any canvas window:
// by the title bar and the corners. (Desktop bridge mocked.)

async function onCanvas(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockBridge(page);
  await page.goto("/");
  const menu = await openMenu(page);
  await menu.getByRole("menuitem", { name: "Layout: Tabs" }).click();
  await expect(page.getByTestId("canvas")).toBeVisible();
}

async function settle(page: Page) {
  await expect(page.getByTestId("canvas-world")).not.toHaveClass(/flying/);
}

const zoom = (page: Page) =>
  page.getByTestId("canvas-world").evaluate((el) => Number(/scale\(([\d.e-]+)\)/.exec((el as HTMLElement).style.transform)![1]));

/** Drags from a point inside `el` by (dx, dy) screen px, in steps. `during` runs mid-drag. */
async function drag(page: Page, el: Locator, dx: number, dy: number, at?: { x: number; y: number }, during?: () => Promise<void>) {
  const b = (await el.boundingBox())!;
  const x = b.x + (at?.x ?? b.width / 2);
  const y = b.y + (at?.y ?? b.height / 2);
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(x + (dx * i) / 8, y + (dy * i) / 8);
  await during?.();
  await page.mouse.up();
}

/** Resizes `win` by its bottom-right corner, then moves it by its title bar. */
async function resizeAndMove(page: Page, win: Locator, during?: () => Promise<void>) {
  await expect(win).toHaveClass(/focused/);
  await settle(page);
  const before = (await win.boundingBox())!;
  const corner = win.locator(".canvas-resize.se");
  const cb = (await corner.boundingBox())!;
  await drag(page, corner, -120, -80, { x: cb.width / 2, y: cb.height / 2 });
  await expect.poll(async () => before.width - (await win.boundingBox())!.width).toBeCloseTo(120, 0);
  expect(before.height - (await win.boundingBox())!.height).toBeCloseTo(80, 0);
  // Drag by the title bar, away from the icon and the close button.
  const sized = (await win.boundingBox())!;
  await drag(page, win.locator(".canvas-window-title"), 180, 110, { x: 160, y: 12 }, during);
  await expect.poll(async () => (await win.boundingBox())!.x - sized.x).toBeCloseTo(180, 0);
  expect((await win.boundingBox())!.y - sized.y).toBeCloseTo(110, 0);
}

test("canvas: a Terminal window moves by its title bar and resizes by its corner", async ({ page }) => {
  await onCanvas(page);
  await page.locator(".home").getByRole("button", { name: "Terminal", exact: true }).click();
  const win = page.locator('.canvas-window[aria-label="Terminal"]');
  await expect(win.locator(".xterm-rows")).toContainText("hello world foo");
  await resizeAndMove(page, win);
});

test("canvas: a Browser window moves by its title bar, its live view following", async ({ page }) => {
  await onCanvas(page);
  await page.locator(".home").getByRole("button", { name: "Browser", exact: true }).click();
  const win = page.locator('.canvas-window[data-window-id^="browser-"]');
  const id = (await win.getAttribute("data-window-id"))!;
  const lastPlace = () => page.evaluate((id) => window.__desktop.browser.places.filter((p) => p.id === id).at(-1), id);
  await expect(win).toHaveClass(/focused/);
  await settle(page);
  await expect.poll(async () => (await lastPlace())?.visible).toBe(true);
  const start = (await lastPlace())!;
  await resizeAndMove(page, win, async () => {
    // Mid-drag the native view is already where the pane is.
    const view = (await win.locator(".browser-view").boundingBox())!;
    await expect.poll(async () => (await lastPlace())?.visible).toBe(true);
    await expect.poll(async () => (await lastPlace())!.x!).toBeCloseTo(view.x, 0);
    expect((await lastPlace())!.x! - start.x!).toBeCloseTo(180, 0);
  });
  // After the drag the view stays live, with the pane's size and place.
  const view = (await win.locator(".browser-view").boundingBox())!;
  await expect.poll(async () => (await lastPlace())!.x!).toBeCloseTo(view.x, 0);
  expect((await lastPlace())!.width!).toBeCloseTo(view.width, 0);
  expect((await lastPlace())!.visible).toBe(true);
});
