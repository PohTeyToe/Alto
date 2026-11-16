import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { TODO_WBN, activeTab, appFrame, dropFile, goHome, homeIcon, iconlessBundle, installByDrop } from "./helpers";

// Files, not installs (decision 19): launchers list an app's files and make
// new ones, folders on Home, Recent for what was opened, deleting with data.
const dir = process.env.SCREENSHOT_DIR ?? "test-results/screens";

const grid = (page: Page) => page.locator(".home .app-grid");
// The user's own entries: pinned built-ins (the App Store) aside.
const gridLabels = (page: Page) => grid(page).locator(":scope > li:not([data-builtin]) .app-label").allTextContents();

async function center(page: Page, name: string) {
  const box = (await grid(page).locator(":scope > li", { hasText: name }).first().boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + 40 };
}

/** Opens a file the way "Open with appOS" does: it runs, and lands in Recent. */
async function openFile(page: Page, name: string, bytes: Uint8Array) {
  const id = await page.evaluate(
    async ({ name, b64 }) => {
      const bin = atob(b64);
      const data = Uint8Array.from(bin, (c) => c.charCodeAt(0));
      const apps = await import("/src/lib/apps.ts" as string);
      return apps.openFile(new File([data], name)) as Promise<string>;
    },
    { name, b64: Buffer.from(bytes).toString("base64") },
  );
  await page.goto(`/apps/${id}`);
  return id;
}

test("a launcher opens its one file; New makes another; then it lists them", async ({ page }) => {
  await page.goto("/");
  await installByDrop(page);
  // One file: the icon opens it, as before.
  await homeIcon(page, "Todo").click();
  await expect(page).toHaveURL(/\/apps\/[\w-]+$/);
  const first = new URL(page.url()).pathname;
  await expect(appFrame(page).getByRole("button", { name: "Add" })).toBeVisible();

  await goHome(page);
  await homeIcon(page, "Todo").click({ button: "right" });
  await page.getByRole("menu", { name: "Todo" }).getByRole("menuitem", { name: "New" }).click();
  await expect(page).not.toHaveURL(new RegExp(`${first}$`));
  await expect(activeTab(page)).toContainText("Todo 2");
  // Two tabs: one per file.
  await expect(page.locator(".app-tabs .app-tab")).toHaveCount(2);

  await goHome(page);
  await homeIcon(page, "Todo").click();
  const sheet = page.getByRole("dialog", { name: "Todo" });
  await expect(sheet.getByRole("list", { name: "Todo files" }).getByRole("listitem")).toHaveCount(2);
  await expect(sheet).toContainText("Todo 2");
  await page.screenshot({ path: join(dir, "launcher-desktop.png") });
  await page.setViewportSize({ width: 390, height: 760 });
  await page.screenshot({ path: join(dir, "launcher-phone.png") });
  await page.setViewportSize({ width: 1280, height: 720 });

  // Deleting a file asks first, then its tab closes.
  await sheet.getByRole("button", { name: "Delete Todo 2" }).click();
  const confirm = page.getByRole("alertdialog", { name: "Delete Todo 2?" });
  await expect(confirm).toContainText("Its data on this device is deleted.");
  await confirm.getByRole("button", { name: "Delete" }).click();
  await expect(page.locator(".app-tabs .app-tab")).toHaveCount(1);
  // Back to one file: the icon opens it again.
  await homeIcon(page, "Todo").click();
  await expect(page).toHaveURL(new RegExp(`${first}$`));
});

test("folders: hold an app over another to make one, rename it, drag apps in and out", async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 });
  await page.goto("/");
  await installByDrop(page);
  for (const name of ["Notes", "Mail"]) {
    await dropFile(page, `${name.toLowerCase()}.wbn`, iconlessBundle(name));
    await expect(homeIcon(page, name)).toBeVisible();
  }
  await expect(page.getByRole("status")).toHaveCount(0, { timeout: 8000 });

  // Notes onto Todo, held there: a folder with both.
  const from = await center(page, "Notes");
  const to = await center(page, "Todo");
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 10 });
  await expect(page.locator("li.is-drop-target")).toHaveCount(1, { timeout: 2000 });
  await page.mouse.up();
  const folder = grid(page).getByRole("button", { name: /^Folder, folder, 2 apps$/ });
  await expect(folder).toBeVisible();
  expect(await gridLabels(page)).toEqual(["Folder", "Mail"]);

  // Mail onto the folder: in.
  const mail = await center(page, "Mail");
  const f = await center(page, "Folder");
  await page.mouse.move(mail.x, mail.y);
  await page.mouse.down();
  await page.mouse.move(f.x, f.y, { steps: 10 });
  await expect(page.locator("li.is-drop-target")).toHaveCount(1, { timeout: 2000 });
  await page.mouse.up();
  await expect(grid(page).getByRole("button", { name: /folder, 3 apps$/ })).toBeVisible();
  await page.screenshot({ path: join(dir, "home-folder-desktop.png") });

  // Open it and rename.
  await grid(page).getByRole("button", { name: /folder, 3 apps$/ }).click();
  const sheet = page.getByRole("dialog", { name: "Folder" });
  await sheet.getByLabel("Folder name").fill("Work");
  await sheet.getByLabel("Folder name").press("Enter");
  await expect(grid(page).getByRole("button", { name: "Work, folder, 3 apps" })).toBeAttached();
  await page.screenshot({ path: join(dir, "folder-desktop.png") });

  // Drag Mail out of the sheet: back on Home.
  const work = page.getByRole("dialog", { name: "Work" });
  const icon = (await work.getByRole("link", { name: "Mail" }).boundingBox())!;
  await page.mouse.move(icon.x + icon.width / 2, icon.y + 30);
  await page.mouse.down();
  await page.mouse.move(icon.x + icon.width / 2, 690, { steps: 12 });
  await page.mouse.up();
  await page.keyboard.press("Escape");
  await expect(homeIcon(page, "Mail")).toBeVisible();
  await expect(grid(page).getByRole("button", { name: "Work, folder, 2 apps" })).toBeVisible();

  // It all survives a reload.
  await page.reload();
  await expect(homeIcon(page, "Mail")).toBeVisible();
  expect(await gridLabels(page)).toEqual(["Work", "Mail"]);
  // An app inside opens from the folder.
  await grid(page).getByRole("button", { name: /^Work/ }).click();
  await page.getByRole("dialog", { name: "Work" }).getByRole("link", { name: "Todo" }).click();
  await expect(appFrame(page).getByRole("button", { name: "Add" })).toBeVisible();

  // The menu moves an app into a folder too (keyboard and touch).
  await goHome(page);
  await homeIcon(page, "Mail").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Move to folder" }).click();
  await page.getByRole("dialog", { name: "Move to folder" }).getByRole("button", { name: /^Work/ }).click();
  await expect(grid(page).getByRole("button", { name: "Work, folder, 3 apps" })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 760 });
  await page.screenshot({ path: join(dir, "home-folder-phone.png") });
});

test("an opened file just runs and lands in Recent; Add to Home keeps it", async ({ page }) => {
  await page.goto("/");
  await openFile(page, "todo.wbn", readFileSync(TODO_WBN));
  // No install step: it runs.
  await expect(appFrame(page).getByRole("button", { name: "Add" })).toBeVisible();
  await goHome(page);
  // Only the pinned built-ins: the opened file is not on Home.
  await expect(grid(page).locator(":scope > li:not([data-builtin])")).toHaveCount(0);
  const recent = page.getByRole("region", { name: "Recent" });
  await expect(recent.getByRole("link", { name: /Todo/ })).toBeVisible();
  await expect(recent).toContainText("Opened file");
  await page.screenshot({ path: join(dir, "recent-desktop.png") });
  await page.setViewportSize({ width: 390, height: 760 });
  await page.screenshot({ path: join(dir, "recent-phone.png") });
  await page.setViewportSize({ width: 1280, height: 720 });

  await recent.getByRole("button", { name: "Add to Home" }).click();
  await expect(homeIcon(page, "Todo")).toBeVisible();
  await expect(page.getByRole("region", { name: "Recent" })).toHaveCount(0);

  // A Recent file can be deleted, with its data.
  await openFile(page, "notes.wbn", iconlessBundle("Notes"));
  await goHome(page);
  await page.getByRole("button", { name: "More for Notes" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("alertdialog", { name: "Delete Notes?" }).getByRole("button", { name: "Delete" }).click();
  await expect(page.getByRole("region", { name: "Recent" })).toHaveCount(0);
  await expect(page.locator(".app-tabs .app-tab", { hasText: "Notes" })).toHaveCount(0);
});

test("deleting an app's last local file erases its data on its origin", async ({ page }) => {
  await page.goto("/");
  await installByDrop(page);
  await homeIcon(page, "Todo").click();
  const frame = appFrame(page);
  await frame.getByRole("textbox").fill("remember me");
  await frame.getByRole("button", { name: "Add" }).click();
  await expect(frame.getByText("remember me")).toBeVisible();
  await goHome(page);
  // Remove asks first; then the app, its file and its data are gone.
  await homeIcon(page, "Todo").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Remove" }).click();
  await page.getByRole("alertdialog", { name: "Remove Todo?" }).getByRole("button", { name: "Remove" }).click();
  await expect(homeIcon(page, "Todo")).toHaveCount(0);
  await installByDrop(page);
  await homeIcon(page, "Todo").click();
  await expect(appFrame(page).getByRole("button", { name: "Add" })).toBeVisible();
  await expect(appFrame(page).getByText("remember me")).toHaveCount(0);
});
