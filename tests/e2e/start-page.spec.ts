import { expect, test, type Page } from "@playwright/test";
import { BundleBuilder } from "wbn";
import { activeTab, appFrame, closeActiveTab, dropFile, installByDrop, openApps, openLauncher, placeWindow, startPage } from "./helpers";
import { mockBridge, useCanvasLayout } from "./desktop-mock";

// A file-based app's start page (src/start, 01-spec/01-app-files.md "Apps and files"): opening an app with
// appos.extension from Apps shows New file, Open…, Recent and All files in its tab; picking or making a file turns
// that tab into the file, in its place. A file opened directly (a link, a reload) skips it. Apps without
// appos.extension open straight in (tests/e2e/files.spec.ts). Home files and hosts: tests/cloud/home-ui.spec.ts.

const DESCRIPTION = "Quick notes, one per file.";

/** A file-based app with no LiveWorkers: its files are on this device. */
function jot(): Uint8Array {
  const b = new BundleBuilder("b2");
  b.addExchange("/", 200, { "content-type": "text/html; charset=utf-8" }, `<!doctype html><title>Jot</title><link rel="manifest" href="/manifest.webmanifest"><body><button>Add</button></body>`);
  b.addExchange("/manifest.webmanifest", 200, { "content-type": "application/manifest+json" }, JSON.stringify({ name: "Jot", description: DESCRIPTION, appos: { extension: "jot" } }));
  b.setPrimaryURL("/");
  return b.createBundle();
}

const start = (page: Page) => startPage(page, "Jot");
const recent = (page: Page) => start(page).getByRole("list", { name: "Recent" }).getByRole("button");
const allFiles = (page: Page) => start(page).getByRole("list", { name: "All files" }).getByRole("button");
const tabIds = (page: Page) => page.locator(".app-tabs .app-tab").evaluateAll((tabs) => tabs.map((t) => t.getAttribute("data-id")));

async function install(page: Page) {
  await page.goto("/");
  await dropFile(page, "jot.wbn", jot());
  await expect(page.getByText("Added Jot")).toBeVisible();
}

/** Makes files of Jot on this device, as New does, named. */
async function makeFiles(page: Page, names: string[]): Promise<string[]> {
  return page.evaluate(async (names) => {
    const { listApps } = await import("/src/lib/apps.ts" as string);
    const files = await import("/src/lib/live-files.ts" as string);
    const app = (await listApps()).find((a: { name: string }) => a.name === "Jot");
    const ids: string[] = [];
    for (const [i, title] of names.entries()) {
      const g = await files.newLiveFile(app);
      await files.updateLiveFile(g.id, { title, openedAt: 1_000 + i });
      ids.push(g.id);
    }
    return ids;
  }, names);
}

test("a file-based app opens on its start page; New file turns the tab into the file, in its place", async ({ page }) => {
  await install(page);
  await installByDrop(page);
  await (await openApps(page)).getByRole("button", { name: "Todo", exact: true }).click();
  await expect(appFrame(page).getByRole("button", { name: "Add" })).toBeVisible();

  await (await openApps(page)).getByRole("button", { name: "Jot", exact: true }).click();
  await expect(page).toHaveURL(/\/apps\/start-[\w-]+$/);
  const startTab = new URL(page.url()).pathname.split("/")[2];
  await expect(start(page).getByRole("heading", { name: "Jot" })).toBeVisible();
  await expect(start(page)).toContainText(DESCRIPTION);
  await expect(activeTab(page)).toContainText("Jot");
  // No files yet: only New file, and where a new one goes.
  await expect(start(page).getByRole("button", { name: "Open…" })).toHaveCount(0);
  await expect(start(page)).toContainText("No files yet. A new one is stored on this device.");

  await start(page).getByRole("button", { name: "New file" }).click();
  await expect(page).toHaveURL(/\/apps\/(?!start-)[\w-]+$/);
  const file = new URL(page.url()).pathname.split("/")[2];
  await expect(appFrame(page).getByRole("button", { name: "Add" })).toBeVisible();
  // The same tab, where it was: second, after Todo's.
  expect((await tabIds(page))[1]).toBe(file);
  expect(await tabIds(page)).not.toContain(startTab);
  await expect(page.locator(".start-pane")).toHaveCount(0);

  // Its file is open: opening the app goes to that tab.
  await (await openApps(page)).getByRole("button", { name: "Jot", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/apps/${file}$`));
  await expect(page.locator(".app-tabs .app-tab")).toHaveCount(2);

  // Closed: the start page again, listing it in Recent and All files. The first file has focus: Enter opens it.
  await closeActiveTab(page);
  await (await openApps(page)).getByRole("button", { name: "Jot", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/apps/${startTab}$`));
  await expect(recent(page)).toHaveCount(1);
  await expect(recent(page).first()).toContainText("This device");
  await expect(recent(page).first()).toContainText(/now|\dm/);
  await expect(allFiles(page)).toHaveCount(1);
  await expect(start(page).getByRole("button", { name: "Open…" })).toHaveCount(0);
  await expect(recent(page).first()).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`/apps/${file}$`));
  await expect(appFrame(page).getByRole("button", { name: "Add" })).toBeVisible();

  // A link straight to the file, or a reload, opens it with no start page.
  await page.goto("/");
  await page.evaluate(() => localStorage.removeItem("appos:tabs"));
  await page.goto(`/apps/${file}`);
  await expect(appFrame(page).getByRole("button", { name: "Add" })).toBeVisible();
  await expect(page.locator(".start-pane")).toHaveCount(0);
  await page.reload();
  await expect(appFrame(page).getByRole("button", { name: "Add" })).toBeVisible();
  await expect(page.locator(".start-pane")).toHaveCount(0);
});

test("the start page lists every file by name, Recent newest first, with a filter past ten", async ({ page }) => {
  await install(page);
  const names = Array.from({ length: 11 }, (_, i) => `Note ${i + 1}`);
  const ids = await makeFiles(page, names);
  await (await openApps(page)).getByRole("button", { name: "Jot", exact: true }).click();
  await expect(allFiles(page)).toHaveCount(11);
  await expect(allFiles(page).first()).toContainText("Note 1");
  await expect(allFiles(page).last()).toContainText("Note 11");
  // Up to 8 in Recent, the one opened last first.
  await expect(recent(page)).toHaveCount(8);
  await expect(recent(page).first()).toContainText("Note 11");
  await expect(recent(page).first()).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(recent(page).nth(1)).toBeFocused();

  const filter = start(page).getByRole("searchbox", { name: "Filter files" });
  await filter.fill("note 1");
  await expect(allFiles(page)).toHaveCount(3);
  await filter.fill("nothing like it");
  await expect(start(page)).toContainText("Nothing matches.");
  await filter.fill("Note 4");
  await allFiles(page).first().click();
  await expect(page).toHaveURL(new RegExp(`/apps/${ids[3]}$`));
  await expect(activeTab(page)).toContainText("Note 4");
  await expect(page.locator(".app-tabs .app-tab")).toHaveCount(1);
});

test("on the canvas, the start page's window becomes the file's, where it was", async ({ page }) => {
  await mockBridge(page);
  await install(page);
  await makeFiles(page, ["Plan"]);
  await useCanvasLayout(page);
  await expect(page.getByTestId("canvas")).toBeVisible();
  const launcher = await openLauncher(page);
  await launcher.locator(".home-grid").getByRole("button", { name: "Jot", exact: true }).click();
  await placeWindow(page);
  const win = page.locator('.canvas-window[aria-label="Jot"]');
  await expect(win.getByRole("region", { name: "Jot" })).toBeVisible();
  const before = await win.boundingBox();
  await win.getByRole("list", { name: "All files" }).getByRole("button").first().click();
  const after = page.locator('.canvas-window[aria-label="Plan"]');
  await expect(after.locator("iframe.app-frame")).toBeVisible();
  await expect(win).toHaveCount(0);
  expect(await after.boundingBox()).toEqual(before);
});
