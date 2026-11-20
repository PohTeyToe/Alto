import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { TODO_WBN, activeTab, appFrame, goHome, homeFile, homeIcon, iconlessBundle, installByDrop, openApps } from "./helpers";

// Files, not installs (decision 19): Home lists files; Apps opens an app on
// its only file or a new one, or lists its files with New; deleting a file
// takes its data. Files from other hosts: tests/cloud/home-ui.spec.ts.
const dir = process.env.SCREENSHOT_DIR ?? "test-results/screens";

const rows = (page: Page) => page.locator(".home .file-row");

/** Opens a file the way "Open with appOS" does: it runs. */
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

test("installing makes no file; Apps opens one; New makes another; then Apps lists them", async ({ page }) => {
  await page.goto("/");
  await installByDrop(page);
  await expect(rows(page)).toHaveCount(0);
  await expect(page.locator(".home-empty")).toHaveText("No files yet. Open an app in Apps.");

  // No file yet: Apps makes one and opens it.
  await (await openApps(page)).getByRole("button", { name: "Todo", exact: true }).click();
  await expect(page).toHaveURL(/\/apps\/[\w-]+$/);
  const first = new URL(page.url()).pathname;
  await expect(appFrame(page).getByRole("button", { name: "Add" })).toBeVisible();
  await goHome(page);
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first()).toContainText("This device");

  // One file: Apps opens it again.
  await (await openApps(page)).getByRole("button", { name: "Todo", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`${first}$`));

  await openApps(page);
  await homeIcon(page, "Todo").click({ button: "right" });
  await page.getByRole("menu", { name: "Todo" }).getByRole("menuitem", { name: "New" }).click();
  await expect(page).not.toHaveURL(new RegExp(`${first}$`));
  await expect(activeTab(page)).toContainText("Todo 2");
  await expect(page.locator(".app-tabs .app-tab")).toHaveCount(2);

  // Both on Home, newest first.
  await goHome(page);
  await expect(rows(page)).toHaveCount(2);
  await expect(rows(page).first()).toContainText("Todo 2");
  await page.screenshot({ path: join(dir, "home-files-desktop.png") });

  // Several: Apps lists them, with New.
  await (await openApps(page)).getByRole("button", { name: "Todo", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "Todo" });
  await expect(sheet.getByRole("list", { name: "Todo files" }).getByRole("listitem")).toHaveCount(2);
  await page.setViewportSize({ width: 390, height: 760 });
  await page.screenshot({ path: join(dir, "launcher-phone.png") });
  await page.setViewportSize({ width: 1280, height: 720 });

  // Deleting a file asks first, then its tab closes.
  await sheet.getByRole("button", { name: "Delete Todo 2" }).click();
  const confirm = page.getByRole("alertdialog", { name: "Delete Todo 2?" });
  await expect(confirm).toContainText("Its data on this device is deleted.");
  await confirm.getByRole("button", { name: "Delete" }).click();
  await expect(page.locator(".app-tabs .app-tab")).toHaveCount(1);
  await expect(rows(page)).toHaveCount(1);
  await homeFile(page, "Todo").click();
  await expect(page).toHaveURL(new RegExp(`${first}$`));
});

test("an opened file just runs and is on Home; Home's menu deletes it", async ({ page }) => {
  await page.goto("/");
  await openFile(page, "todo.wbn", readFileSync(TODO_WBN));
  await expect(appFrame(page).getByRole("button", { name: "Add" })).toBeVisible();
  await goHome(page);
  await expect(homeFile(page, "Todo")).toBeVisible();

  await openFile(page, "notes.wbn", iconlessBundle("Notes"));
  await goHome(page);
  await expect(rows(page)).toHaveCount(2);
  await page.getByRole("button", { name: "More for Notes" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("alertdialog", { name: "Delete Notes?" }).getByRole("button", { name: "Delete" }).click();
  await expect(rows(page)).toHaveCount(1);
  await expect(page.locator(".app-tabs .app-tab", { hasText: "Notes" })).toHaveCount(0);

  // The Delete key on a file asks too; Cancel (the default) keeps it. A right-click is the menu.
  await rows(page).first().locator(".file-row-open").press("Delete");
  const confirm = page.getByRole("alertdialog", { name: "Delete Todo?" });
  await expect(confirm.getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(confirm).toHaveCount(0);
  await rows(page).first().locator(".file-row-open").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Delete…" }).click();
  await confirm.getByRole("button", { name: "Cancel" }).click();
  await expect(confirm).toHaveCount(0);
  // Right after a Cancel, the key asks again.
  await rows(page).first().locator(".file-row-open").press("Delete");
  await expect(confirm).toBeVisible();
  await confirm.getByRole("button", { name: "Cancel" }).click();
  await expect(rows(page)).toHaveCount(1);
});

test("removing an app deletes its files and their data on its origin", async ({ page }) => {
  await page.goto("/");
  await installByDrop(page);
  await (await openApps(page)).getByRole("button", { name: "Todo", exact: true }).click();
  const frame = appFrame(page);
  await frame.getByRole("textbox").fill("remember me");
  await frame.getByRole("button", { name: "Add" }).click();
  await expect(frame.getByText("remember me")).toBeVisible();
  // Remove asks first; then the app, its file and its data are gone.
  await openApps(page);
  await homeIcon(page, "Todo").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Remove" }).click();
  await page.getByRole("alertdialog", { name: "Remove Todo?" }).getByRole("button", { name: "Remove" }).click();
  await expect(rows(page)).toHaveCount(0);
  await installByDrop(page);
  await (await openApps(page)).getByRole("button", { name: "Todo", exact: true }).click();
  await expect(appFrame(page).getByRole("button", { name: "Add" })).toBeVisible();
  await expect(appFrame(page).getByText("remember me")).toHaveCount(0);
});
