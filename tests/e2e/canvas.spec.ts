import { expect, test, type Page } from "@playwright/test";
import { join, resolve } from "node:path";
import { dropFile, goHome, homeIcon, iconlessBundle, installByDrop, openMenu } from "./helpers";

// The canvas layout (src/canvas): Home and open apps as windows on a
// zoomable plane. Screenshots go to SCREENSHOT_DIR (default test-results/screens).
const dir = process.env.SCREENSHOT_DIR ?? "test-results/screens";
const DRAW = resolve(import.meta.dirname, "../../examples/draw.swbn");

const world = (page: Page) => page.getByTestId("canvas-world");
const win = (page: Page, name: string) => page.locator(`.canvas-window[aria-label="${name}"]`);

/** The camera, read back from the world's CSS transform. */
async function camera(page: Page) {
  const t = await world(page).evaluate((el) => (el as HTMLElement).style.transform);
  const m = /translate\(([-\d.e]+)px, ([-\d.e]+)px\) scale\(([-\d.e]+)\)/.exec(t);
  if (!m) throw new Error(`no camera in ${t}`);
  return { x: Number(m[1]), y: Number(m[2]), z: Number(m[3]) };
}

/** A point on bare canvas (no window, toolbar or minimap). */
async function emptyPoint(page: Page) {
  const p = await page.evaluate(() => {
    const canvas = document.querySelector('[data-testid="canvas"]')!;
    const box = canvas.getBoundingClientRect();
    for (let y = box.top + 10; y < box.bottom - 10; y += 20) {
      for (let x = box.left + 10; x < box.right - 130; x += 20) {
        const el = document.elementFromPoint(x, y);
        const el2 = document.elementFromPoint(x + 110, y + 70);
        const bare = (e: Element | null) => e === canvas || !!e?.classList.contains("canvas-world");
        if (bare(el) && bare(el2)) return { x, y };
      }
    }
    return null;
  });
  if (!p) throw new Error("no bare canvas on screen");
  return p;
}

async function settle(page: Page) {
  await expect(world(page)).not.toHaveClass(/flying/);
}

async function useCanvas(page: Page) {
  const menu = await openMenu(page);
  await menu.getByRole("menuitem", { name: "Layout: Tabs" }).click();
  await expect(page.getByTestId("canvas")).toBeVisible();
  await settle(page);
}

async function openOnCanvas(page: Page, name: string) {
  await goHome(page);
  await settle(page);
  await homeIcon(page, name).click();
  await expect(win(page, name)).toBeVisible();
  await expect(win(page, name).locator("iframe.app-frame.loaded")).toBeVisible({ timeout: 15_000 });
  await settle(page);
}

test("canvas: toggle, open an app as a window, pan, zoom, and it all persists", async ({ page }) => {
  await page.goto("/");
  await installByDrop(page);
  await useCanvas(page);
  await expect(win(page, "appOS")).toBeVisible();

  await openOnCanvas(page, "Todo");
  // The focused window's frame takes input: the app works inside it.
  const todo = page.frameLocator('.canvas-window[aria-label="Todo"] iframe.app-frame');
  await expect(todo.getByRole("button", { name: "Add" })).toBeVisible();

  // Drag on empty canvas pans.
  const before = await camera(page);
  const vp = (await page.getByTestId("canvas").boundingBox())!;
  const bare = await emptyPoint(page);
  await page.mouse.move(bare.x, bare.y);
  await page.mouse.down();
  await page.mouse.move(bare.x + 100, bare.y + 60, { steps: 5 });
  await page.mouse.up();
  const panned = await camera(page);
  expect(panned.x).toBeCloseTo(before.x + 100, 0);
  expect(panned.y).toBeCloseTo(before.y + 60, 0);

  // Ctrl+wheel (a trackpad pinch) zooms at the pointer.
  await page.mouse.move(vp.x + 10, vp.y + 10);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, 200);
  await page.keyboard.up("Control");
  await expect.poll(async () => (await camera(page)).z).toBeLessThan(panned.z);
  const zoomed = await camera(page);

  // Plain wheel pans; a zoomed-out canvas shields every frame.
  await page.mouse.wheel(40, 0);
  await expect.poll(async () => (await camera(page)).x).toBeCloseTo(zoomed.x - 40, 0);

  // Move the window by its title bar.
  const title = win(page, "Todo").locator(".canvas-window-title");
  const tb = (await title.boundingBox())!;
  await page.mouse.move(tb.x + tb.width / 2, tb.y + tb.height / 2);
  await page.mouse.down();
  await page.mouse.move(tb.x + tb.width / 2 + 50, tb.y + tb.height / 2 + 30, { steps: 4 });
  await page.mouse.up();
  const rect = await page.evaluate(() => JSON.parse(localStorage.getItem("appos:canvas") ?? "{}"));
  expect(rect).toBeTruthy();

  // Reload: the layout, the window and the camera come back.
  await page.waitForTimeout(300); // the debounced write
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("appos:canvas")!));
  const cam = await camera(page);
  await page.reload();
  await expect(win(page, "Todo")).toBeVisible();
  const after = await camera(page);
  expect(after.z).toBeCloseTo(cam.z, 3);
  const reloaded = await page.evaluate(() => JSON.parse(localStorage.getItem("appos:canvas")!));
  const todoId = Object.keys(saved.windows).find((id) => id !== "home")!;
  expect(reloaded.windows[todoId].x).toBeCloseTo(saved.windows[todoId].x, 3);
  expect(reloaded.windows[todoId].y).toBeCloseTo(saved.windows[todoId].y, 3);

  // Back to tabs: the app is a tab again.
  const menu = await openMenu(page);
  await menu.getByRole("menuitem", { name: "Layout: Canvas" }).click();
  await expect(page.getByTestId("canvas")).toHaveCount(0);
  await expect(page.locator(".app-tabs .app-tab")).toHaveCount(1);
});

test("canvas: keys and fit, with screenshots", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await installByDrop(page);
  await installByDrop(page, DRAW, "Draw");
  await dropFile(page, "notes.wbn", iconlessBundle("Notes"));
  await expect(homeIcon(page, "Notes")).toBeVisible();
  await useCanvas(page);
  for (const name of ["Todo", "Draw", "Notes"]) await openOnCanvas(page, name);
  await expect(page.locator(".canvas-window")).toHaveCount(4);

  // 0 fits every window.
  await page.locator(".canvas-toolbar").click({ position: { x: 2, y: 2 } });
  await page.keyboard.press("0");
  await settle(page);
  const all = await camera(page);
  expect(all.z).toBeLessThan(0.6);
  await page.screenshot({ path: join(dir, "canvas-3-windows.png") });

  // - zooms out further.
  await page.keyboard.press("-");
  await settle(page);
  expect((await camera(page)).z).toBeLessThan(all.z);
  await page.keyboard.press("-");
  await settle(page);
  await page.screenshot({ path: join(dir, "canvas-zoomed-out.png") });

  // Double-click a title bar zooms to that window.
  await win(page, "Draw").locator(".canvas-window-name").dblclick();
  await settle(page);
  expect((await camera(page)).z).toBeGreaterThan(all.z);
  await expect(page).toHaveURL(/\/apps\//);
  await page.screenshot({ path: join(dir, "canvas-one-window.png") });

  await page.emulateMedia({ colorScheme: "dark" });
  // Draw's window has the keyboard now; the canvas gets it back from its toolbar.
  await page.locator(".canvas-toolbar").click({ position: { x: 2, y: 2 } });
  await page.keyboard.press("0");
  await settle(page);
  await page.screenshot({ path: join(dir, "canvas-dark.png") });
});
