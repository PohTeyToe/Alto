import { expect, test, type Page } from "@playwright/test";
import { mockBridge, useCanvasLayout } from "./desktop-mock";

// Folders dropped on the canvas in appOS Desktop become icons; the icon's
// menu opens a Terminal there. The bridge is a mock (desktop-mock.ts): a
// dropped File named "proj" is the folder /Users/me/proj.

async function dropFolder(page: Page, name: string, at: { x: number; y: number }) {
  await page.evaluate(
    ({ name, at }) => {
      const dt = new DataTransfer();
      dt.items.add(new File([], name));
      const el = document.querySelector("[data-testid=canvas]")!;
      el.dispatchEvent(new DragEvent("dragenter", { dataTransfer: dt, bubbles: true, cancelable: true, clientX: at.x, clientY: at.y }));
      el.dispatchEvent(new DragEvent("dragover", { dataTransfer: dt, bubbles: true, cancelable: true, clientX: at.x, clientY: at.y }));
      el.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true, clientX: at.x, clientY: at.y }));
    },
    { name, at },
  );
}

const icon = (page: Page, name: string) => page.locator(".canvas-icon", { hasText: name });

test("canvas icons: a dropped folder becomes an icon that opens a Terminal there", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockBridge(page);
  await page.goto("/");
  await useCanvasLayout(page);

  await dropFolder(page, "proj", { x: 300, y: 300 });
  await expect(icon(page, "proj")).toBeVisible();
  await expect(page.locator(".drop-overlay")).toHaveCount(0);
  // Where it was dropped (centred on the point).
  const box = (await icon(page, "proj").boundingBox())!;
  expect(Math.abs(box.x + box.width / 2 - 300)).toBeLessThan(box.width);
  expect(Math.abs(box.y - 300)).toBeLessThan(box.height);

  // Drag moves it.
  await page.mouse.move(box.x + box.width / 2, box.y + 30);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 80, box.y + 70, { steps: 5 });
  await page.mouse.up();
  const moved = (await icon(page, "proj").boundingBox())!;
  expect(moved.x - box.x).toBeGreaterThan(40);
  // No pan: the drag was the icon's.
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // It persists across a reload.
  await page.waitForTimeout(300);
  await page.reload();
  await page.getByTestId("canvas").waitFor();
  await expect(icon(page, "proj")).toBeVisible();

  // Right-click: the native menu (mock picks Open in Terminal).
  await icon(page, "proj").click({ button: "right" });
  await expect(page).toHaveURL(/\/apps\/terminal-[0-9a-f]+$/);
  expect(await page.evaluate(() => window.__desktop.menus)).toEqual(["/Users/me/proj"]);
  const id = page.url().split("/").at(-1)!;
  await expect.poll(() => page.evaluate((id) => window.__desktop.cwds[id], id)).toBe("/Users/me/proj");
  await expect(page.locator(`.canvas-window[data-window-id="${id}"]`)).toBeVisible();

  // Double-click opens another one there; an ordinary Terminal still starts at home.
  await page.goto("/");
  await page.getByTestId("canvas").waitFor();
  await icon(page, "proj").dblclick();
  await expect(page).toHaveURL(/\/apps\/terminal-[0-9a-f]+$/);
  const id2 = page.url().split("/").at(-1)!;
  expect(id2).not.toBe(id);
  await expect.poll(() => page.evaluate((id) => window.__desktop.cwds[id], id2)).toBe("/Users/me/proj");

  // Remove from Canvas.
  await page.evaluate(() => (window.__menuChoice = "remove"));
  // (The new terminal windows may sit over it now.)
  await icon(page, "proj").dispatchEvent("contextmenu");
  await expect(icon(page, "proj")).toHaveCount(0);
});

test("canvas icons: an app bundle dropped on the canvas still installs", async ({ page }) => {
  await mockBridge(page);
  await page.goto("/");
  await useCanvasLayout(page);
  await dropFolder(page, "thing.swbn", { x: 300, y: 300 });
  await expect(page.locator(".canvas-icon")).toHaveCount(0);
});
