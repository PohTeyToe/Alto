import { expect, test, type Locator, type Page } from "@playwright/test";
import { homeIcon, installByDrop, openLauncher, placeWindow } from "./helpers";
import { mockBridge, useCanvasLayout } from "./desktop-mock";

// The built-in Terminal and Browser move and resize like any canvas window:
// by the title bar and the corners. (Desktop bridge mocked.)

async function onCanvas(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockBridge(page);
  await page.goto("/");
  await useCanvasLayout(page);
  await expect(page.getByTestId("canvas")).toBeVisible();
  await openLauncher(page);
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
  await placeWindow(page);
  const win = page.locator('.canvas-window[aria-label="Terminal"]');
  await expect(win.locator(".xterm-rows")).toContainText("hello world foo");
  await resizeAndMove(page, win);
});

test("canvas: a moving Browser window hides its live view and shows a still, then comes back in place", async ({ page }) => {
  await onCanvas(page);
  await page.locator(".home").getByRole("button", { name: "Browser", exact: true }).click();
  await placeWindow(page);
  const win = page.locator('.canvas-window[data-window-id^="browser-"]');
  const id = (await win.getAttribute("data-window-id"))!;
  const lastPlace = () => page.evaluate((id) => window.__desktop.browser.places.filter((p) => p.id === id).at(-1), id);
  const pane = win.locator(".browser-view");
  await expect(win).toHaveClass(/focused/);
  await settle(page);
  await expect.poll(async () => (await lastPlace())?.visible).toBe(true);
  await expect(pane).toHaveAttribute("data-live", "true");
  // A still was taken ahead (the page loaded, or the press on the title bar).
  await expect.poll(() => page.evaluate((id) => window.__desktop.browser.snapshots.includes(id), id)).toBe(true);
  await resizeAndMove(page, win, async () => {
    // Mid-drag: the native view is hidden and the pane shows the still, in the DOM.
    await expect.poll(async () => (await lastPlace())?.visible).toBe(false);
    await expect(pane).toHaveAttribute("data-moving", "true");
    await expect(pane.locator("img.browser-still")).toBeVisible();
  });
  // After the drag settles, the view is live again, with the pane's size and place.
  await expect.poll(async () => (await lastPlace())?.visible).toBe(true);
  await expect(pane).toHaveAttribute("data-live", "true");
  await expect(pane.locator("img.browser-still")).toHaveCount(0);
  const view = (await pane.boundingBox())!;
  const p = (await lastPlace())!;
  expect(p.x!).toBeCloseTo(view.x, 0);
  expect(p.y!).toBeCloseTo(view.y, 0);
  expect(p.width!).toBeCloseTo(view.width, 0);
  expect(p.height!).toBeCloseTo(view.height, 0);
  // The window's rounded bottom corners, for main to clip the view to.
  expect(p.radius!).toBeGreaterThan(0);
  // Behind the view: the theme surface (not a hard-coded white) until the page's colour is known.
  const bgs = await pane.evaluate((el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el.parentElement!).backgroundColor]);
  expect(bgs[0]).toBe(bgs[1]);
  // One hide per gesture, not one per frame: bounds go out only once still.
  const places = await page.evaluate((id) => window.__desktop.browser.places.filter((p) => p.id === id), id);
  const hides = places.filter((p) => !p.visible).length;
  expect(hides).toBeLessThanOrEqual(4);
});

test("canvas: zooming hides the Browser view; the still scales with the window", async ({ page }) => {
  await onCanvas(page);
  await page.locator(".home").getByRole("button", { name: "Browser", exact: true }).click();
  await placeWindow(page);
  const win = page.locator('.canvas-window[data-window-id^="browser-"]');
  const id = (await win.getAttribute("data-window-id"))!;
  const lastPlace = () => page.evaluate((id) => window.__desktop.browser.places.filter((p) => p.id === id).at(-1), id);
  const pane = win.locator(".browser-view");
  await settle(page);
  await expect.poll(async () => (await lastPlace())?.visible).toBe(true);
  await expect.poll(() => page.evaluate((id) => window.__desktop.browser.snapshots.includes(id), id)).toBe(true);
  // Watch the pane: each still shown, its size against the pane's.
  await pane.evaluate((el) => {
    const seen: { w: number; h: number }[] = [];
    (window as unknown as { __stills: typeof seen }).__stills = seen;
    new MutationObserver(() => {
      const img = el.querySelector("img.browser-still");
      if (!img) return;
      const a = img.getBoundingClientRect();
      const b = el.getBoundingClientRect();
      seen.push({ w: a.width / b.width, h: a.height / b.height });
    }).observe(el, { childList: true, subtree: true });
  });
  const box = (await pane.boundingBox())!;
  const hidesBefore = await page.evaluate((id) => window.__desktop.browser.places.filter((p) => p.id === id && !p.visible).length, id);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  // A pinch out (ctrl+wheel), a few steps: the pane stays on screen.
  await page.keyboard.down("Control");
  for (let i = 0; i < 4; i++) await page.mouse.wheel(0, 30);
  await page.keyboard.up("Control");
  // The view hid, and the still showed at the pane's size (it was taken at
  // the pane's own CSS size, so it scales with the window).
  await expect
    .poll(() => page.evaluate((id) => window.__desktop.browser.places.filter((p) => p.id === id && !p.visible).length, id))
    .toBeGreaterThan(hidesBefore);
  const stills = await page.evaluate(() => (window as unknown as { __stills: { w: number; h: number }[] }).__stills);
  expect(stills.length).toBeGreaterThan(0);
  expect(stills[0].w).toBeCloseTo(1, 2);
  expect(stills[0].h).toBeCloseTo(1, 2);
  await expect.poll(async () => (await lastPlace())?.visible).toBe(true);
  const z = await zoom(page);
  expect((await lastPlace())!.zoom!).toBeCloseTo(z, 2);
});

/** Reloads with the camera at zoom `z`, the window on screen (the store reads it on load). */
async function atZoom(page: Page, z: number) {
  // The window is saved (the store writes after a moment).
  await expect
    .poll(() => page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem("appos:canvas") ?? "{}").windows ?? {}).length))
    .toBe(2);
  await page.addInitScript((z) => {
    try {
      const s = JSON.parse(localStorage.getItem("appos:canvas") ?? "null");
      // The (one) open window, 600 x 400, near the top left, at zoom z.
      const entry = Object.entries(s.windows as Record<string, { x: number; y: number; w: number; h: number }>).find(
        ([id]) => id !== "home",
      );
      if (entry) Object.assign(entry[1], { w: 600, h: 400 });
      const r = entry?.[1];
      const camera = r ? { x: 200 - r.x * z, y: 200 - r.y * z, z } : { x: 80, y: 80, z };
      localStorage.setItem("appos:canvas", JSON.stringify({ ...s, camera }));
    } catch {
      // No saved canvas.
    }
  }, z);
  await page.reload();
  await expect.poll(() => zoom(page)).toBe(z);
  await settle(page);
}

/** A drag of (dx, dy) on screen, sampled mid-drag: the grabbed point stays under the cursor. */
async function dragKeepsGrab(page: Page, handle: Locator, moved: Locator, dx: number, dy: number) {
  const h = (await handle.boundingBox())!;
  const before = (await moved.boundingBox())!;
  const x = h.x + Math.min(60, h.width / 2);
  const y = h.y + h.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(x + (dx * i) / 10, y + (dy * i) / 10);
  const mid = (await moved.boundingBox())!;
  await page.mouse.up();
  expect(mid.x - before.x).toBeCloseTo(dx, 0);
  expect(mid.y - before.y).toBeCloseTo(dy, 0);
}

for (const z of [0.5, 1, 1.5]) {
  for (const name of ["Terminal", "Browser", "Todo"]) {
    test(`canvas at ${z * 100}%: a ${name} window moves exactly with the mouse`, async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await mockBridge(page);
      await page.goto("/");
      if (name === "Todo") await installByDrop(page);
      await useCanvasLayout(page);
      await openLauncher(page);
      if (name === "Todo") await homeIcon(page, name).click();
      else await page.locator(".home").getByRole("button", { name, exact: true }).click();
      await placeWindow(page);
      await settle(page);
      await atZoom(page, z);
      const win = page.locator(".canvas-window");
      await expect(win).toHaveCount(1);
      // On screen px: the grabbed point stays under the cursor (world: px / zoom).
      await dragKeepsGrab(page, win.locator(".canvas-window-title"), win, 140, 90);
      // Corners resize by the same amount (the top left one: the bottom
      // right may be under the canvas's tools).
      const before = (await win.boundingBox())!;
      const corner = win.locator(".canvas-resize.nw");
      const cb = (await corner.boundingBox())!;
      await drag(page, corner, -60, -40, { x: cb.width / 2, y: cb.height / 2 });
      const after = (await win.boundingBox())!;
      expect(after.width - before.width).toBeCloseTo(60, 0);
      expect(after.height - before.height).toBeCloseTo(40, 0);
    });
  }
}

test("Home: a dragged icon stays under the cursor inside a scaled container", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockBridge(page);
  await page.goto("/");
  await installByDrop(page);
  await useCanvasLayout(page);
  await openLauncher(page);
  // As Home in a zoomed canvas window: its grid drawn at 1.5x.
  await page.addStyleTag({ content: ".canvas-launcher-body .home { transform: scale(1.5); transform-origin: 0 0; }" });
  await page.waitForTimeout(300);
  const li = page.locator(".home .app-grid > li[data-id]").first();
  await dragKeepsGrab(page, li, li, 90, 40);
});
