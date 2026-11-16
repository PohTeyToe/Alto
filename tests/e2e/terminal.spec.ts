import { expect, test, type Page } from "@playwright/test";
import { join } from "node:path";
import { goHome, installByDrop, openMenu } from "./helpers";

// The built-in Terminal (src/terminal) is an app on Home inside appOS
// Desktop. Here the desktop bridge (window.apposDesktop) is a mock: it
// records calls and echoes input.
const dir = process.env.SCREENSHOT_DIR ?? "test-results/screens";

declare global {
  interface Window {
    __term: { opened: string[]; written: string[]; closed: string[] };
  }
}

async function mockBridge(page: Page) {
  await page.addInitScript(() => {
    const log = { opened: [] as string[], written: [] as string[], closed: [] as string[] };
    const listeners = new Set<(id: string, data: string) => void>();
    const emit = (id: string, data: string) => setTimeout(() => listeners.forEach((fn) => fn(id, data)), 0);
    window.__term = log;
    window.apposDesktop = {
      version: 1,
      platform: "darwin",
      terminal: {
        async open(id) {
          log.opened.push(id);
          emit(id, "hello world foo\r\n$ ");
          return { replay: "", created: true, shell: "zsh" };
        },
        write(id, data) {
          log.written.push(data);
          emit(id, data);
        },
        resize() {},
        close(id) {
          log.closed.push(id);
        },
        onData(fn) {
          listeners.add(fn);
          return () => listeners.delete(fn);
        },
        onExit() {
          return () => {};
        },
      },
    };
  });
}

const terminalIcon = (page: Page) => page.locator(".home").getByRole("button", { name: "Terminal", exact: true });

test("terminal: no Terminal app in the browser", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".home")).toBeVisible();
  await expect(page.locator(".home .app-grid, .home .home-empty").first()).toBeVisible();
  await expect(terminalIcon(page)).toHaveCount(0);
  const menu = await openMenu(page);
  await expect(menu.getByRole("menuitem", { name: /terminal/i })).toHaveCount(0);
});

test("terminal: an app on Home in appOS Desktop, opens terminals as tabs", async ({ page }) => {
  await mockBridge(page);
  await page.goto("/");
  await installByDrop(page);
  await expect(terminalIcon(page)).toBeVisible();
  await page.screenshot({ path: join(dir, "home-terminal.png") });
  // Not in appOS's menu any more.
  const menu = await openMenu(page);
  await expect(menu.getByRole("menuitem", { name: /terminal/i })).toHaveCount(0);
  await page.keyboard.press("Escape");

  // None open: the icon starts one, in a tab.
  await goHome(page);
  await terminalIcon(page).click();
  await expect(page).toHaveURL(/\/apps\/terminal-[0-9a-f]+$/);
  await expect(page.locator(".app-tabs .app-tab.active")).toContainText("Terminal");
  await expect(page.locator(".app-pane.active.terminal-pane .xterm-rows")).toContainText("hello world foo");
  // One shell (dev mode's StrictMode may attach twice).
  expect(await page.evaluate(() => new Set(window.__term.opened).size)).toBe(1);
  await page.keyboard.type("ls");
  await expect.poll(() => page.evaluate(() => window.__term.written.join(""))).toContain("ls");

  // One open: the launcher lists it, with New.
  await goHome(page);
  await terminalIcon(page).click();
  const sheet = page.getByRole("dialog", { name: "Terminal" });
  await expect(sheet.getByRole("button", { name: /Terminal 1/ })).toBeVisible();
  await sheet.getByRole("button", { name: "New" }).click();
  await expect(page.locator(".app-tabs .app-tab")).toHaveCount(2);
  expect(await page.evaluate(() => new Set(window.__term.opened).size)).toBe(2);
});

test("terminal: opens as a canvas window, and clicks land on the right cell when zoomed", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockBridge(page);
  await page.goto("/");
  const menu = await openMenu(page);
  await menu.getByRole("menuitem", { name: "Layout: Tabs" }).click();
  await expect(page.getByTestId("canvas")).toBeVisible();
  await terminalIcon(page).click();
  const win = page.locator('.canvas-window[aria-label="Terminal"]');
  await expect(win).toBeVisible();
  const rows = win.locator(".xterm-rows");
  await expect(rows).toContainText("hello world foo");

  // Zoom to 50% with the toolbar, then double-click "foo" (columns 12–14).
  await page.getByTestId("canvas").focus();
  for (let i = 0; i < 3; i++) await page.getByRole("button", { name: "Zoom out" }).click();
  await expect(page.getByTestId("canvas-world")).not.toHaveClass(/flying/);
  const z = await page.getByTestId("canvas-world").evaluate((el) => Number(/scale\(([\d.]+)\)/.exec((el as HTMLElement).style.transform)![1]));
  expect(z).toBeLessThan(0.6);
  await win.locator(".canvas-window-title").click();
  await expect(win).toHaveClass(/interactive/);
  const row = rows.locator("> div").first();
  const span = row.locator("span", { hasText: "hello" }).first();
  const sb = (await span.boundingBox())!;
  const text = (await span.textContent())!;
  const cell = sb.width / text.length; // on screen, scaled
  await page.mouse.dblclick(sb.x + cell * 13.5, sb.y + sb.height / 2);
  const sel = win.locator(".xterm-selection div").first();
  await expect(sel).toBeVisible();
  const left = await sel.evaluate((el) => parseFloat((el as HTMLElement).style.left));
  expect(left / (cell / z)).toBeCloseTo(12, 0);
});
