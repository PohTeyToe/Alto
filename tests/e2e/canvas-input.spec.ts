import { expect, test, type Page } from "@playwright/test";
import { BundleBuilder } from "wbn";
import { dropFile, goHome, homeIcon, openMenu } from "./helpers";

// Input inside canvas windows at any zoom: pointer events land under the
// cursor, and the focused window gets the keyboard.

/** A tiny app that reports where a pointer landed and what was typed. */
function probeBundle(): Uint8Array {
  const html = `<!doctype html><title>Probe</title>
<style>html,body{margin:0;height:100%}#pad{position:fixed;inset:0}#field{position:relative;z-index:1}</style>
<body><div id="pad"></div><output id="at">none</output><input id="field" aria-label="Field"><script src="/probe.js"></script></body>`;
  const js = `const at = document.getElementById("at");
document.getElementById("pad").addEventListener("pointerdown", (e) => {
  at.textContent = Math.round(e.clientX) + "," + Math.round(e.clientY);
});`;
  const b = new BundleBuilder("b2");
  b.addExchange("/", 200, { "content-type": "text/html; charset=utf-8" }, html);
  b.addExchange("/probe.js", 200, { "content-type": "text/javascript" }, js);
  b.setPrimaryURL("/");
  return b.createBundle();
}

const world = (page: Page) => page.getByTestId("canvas-world");
const win = (page: Page, name: string) => page.locator(`.canvas-window[aria-label="${name}"]`);
const FRAME = '.canvas-window[aria-label="Probe"] iframe.app-frame';

async function zoom(page: Page) {
  const t = await world(page).evaluate((el) => (el as HTMLElement).style.transform);
  return Number(/scale\(([-\d.e]+)\)/.exec(t)![1]);
}

async function settle(page: Page) {
  await expect(world(page)).not.toHaveClass(/flying/);
}

/** Puts the camera at zoom `z` with the Probe window centred, through the
 * canvas store (the dev server serves the app's own module instance). */
async function lookAt(page: Page, z: number) {
  const id = await win(page, "Probe").getAttribute("data-window-id");
  const vp = (await page.getByTestId("canvas").boundingBox())!;
  await page.evaluate(
    async ({ id, z, w, h }) => {
      const url = "/src/canvas/store.ts";
      const store = (await import(/* @vite-ignore */ url)) as typeof import("../../src/canvas/store");
      const r = store.getCanvas().windows[id!];
      store.setCamera({ x: w / 2 - (r.x + r.w / 2) * z, y: h / 2 - (r.y + r.h / 2) * z, z });
    },
    { id, z, w: vp.width, h: vp.height },
  );
  await expect.poll(() => zoom(page)).toBeCloseTo(z, 3);
  return vp;
}

async function openProbe(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await dropFile(page, "probe.wbn", probeBundle());
  await expect(homeIcon(page, "Probe")).toBeVisible();
  const menu = await openMenu(page);
  await menu.getByRole("menuitem", { name: "Layout: Tabs" }).click();
  await settle(page);
  await goHome(page);
  await homeIcon(page, "Probe").click();
  await expect(page.locator(`${FRAME}.loaded`)).toBeVisible({ timeout: 15_000 });
  await settle(page);
}

for (const z of [0.5, 1.5]) {
  test(`canvas: a click inside an app lands under the cursor at ${z * 100}% zoom`, async ({ page }) => {
    await openProbe(page);
    const vp = await lookAt(page, z);
    await expect(win(page, "Probe")).toHaveClass(/interactive/);
    const box = (await page.locator(FRAME).boundingBox())!;
    const probe = page.frameLocator(FRAME);
    for (const [dx, dy] of [[0, 0], [-80, -50], [120, 90]]) {
      const x = vp.x + vp.width / 2 + dx;
      const y = vp.y + vp.height / 2 + dy;
      await page.mouse.click(x, y);
      const want = [Math.round((x - box.x) / z), Math.round((y - box.y) / z)];
      await expect
        .poll(async () => {
          const [ax, ay] = (await probe.locator("#at").textContent())!.split(",").map(Number);
          return Math.abs(ax - want[0]) <= 2 && Math.abs(ay - want[1]) <= 2 ? "ok" : `${ax},${ay} (want ${want})`;
        })
        .toBe("ok");
    }
  });
}

test("canvas: the focused window takes the keyboard at 30% zoom", async ({ page }) => {
  await openProbe(page);
  await lookAt(page, 0.3);
  // Focus Home, then the app's window again, by their title bars.
  await win(page, "appOS").locator(".canvas-window-title").click();
  await expect(win(page, "Probe")).not.toHaveClass(/focused/);
  await win(page, "Probe").locator(".canvas-window-title").click();
  await expect(win(page, "Probe")).toHaveClass(/interactive/);
  const probe = page.frameLocator(FRAME);
  await probe.locator("#field").click();
  await page.keyboard.type("hi-0+f");
  await expect(probe.locator("#field")).toHaveValue("hi-0+f");
  // Typing in the app never drove the canvas shortcuts.
  expect(await zoom(page)).toBeCloseTo(0.3, 3);
  // On the canvas's background, the bare keys zoom again.
  await page.locator(".canvas-toolbar").click({ position: { x: 2, y: 2 } });
  await page.getByTestId("canvas").focus();
  await page.keyboard.press("=");
  await settle(page);
  expect(await zoom(page)).toBeGreaterThan(0.3);
});
