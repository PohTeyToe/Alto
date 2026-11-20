import { devices, expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { TODO_WBN, activeTab, appFrame, homeIcon, openApp, openApps } from "./helpers";

// The Dev tab's Upload button: the same install path as a drop, for phones.

test("Upload on the Dev tab installs an unsigned .wbn, labelled Unsigned", async ({ page }) => {
  await page.goto("/dev");
  const upload = page.getByRole("button", { name: "Upload app file" });
  await expect(upload).toBeVisible();
  await expect(page.getByLabel("App file to install")).toHaveAttribute("accept", ".swbn,.wbn");
  await page.getByLabel("App file to install").setInputFiles(TODO_WBN);
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("status")).toHaveText("Added Todo");
  await openApp(page);
  await expect(appFrame(page).getByText("Drop a bundle into appOS")).toBeVisible();
  await expect(activeTab(page)).toHaveAttribute("data-publisher", "Unsigned");
});

test("Upload refuses files that aren't app bundles", async ({ page }) => {
  await page.goto("/dev");
  await page.getByLabel("App file to install").setInputFiles({
    name: "notes.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("hi"),
  });
  await expect(page.getByRole("status")).toHaveText(/Only app bundles/);
  await openApps(page);
  await expect(homeIcon(page, "Todo")).toHaveCount(0);
});

test.describe("iOS", () => {
  // iPhone screen, touch and user agent, in Chromium.
  const { userAgent, viewport, deviceScaleFactor, isMobile, hasTouch } = devices["iPhone 15"];
  test.use({ userAgent, viewport, deviceScaleFactor, isMobile, hasTouch });

  test("the picker accepts any file there, and the file is checked after picking", async ({ page }) => {
    await page.goto("/dev");
    const input = page.getByLabel("App file to install");
    await expect(input).toHaveAttribute("accept", "");
    await input.setInputFiles({ name: "todo.wbn", mimeType: "", buffer: readFileSync(TODO_WBN) });
    await expect(page.getByRole("status")).toHaveText("Added Todo");
    await openApps(page);
    await expect(homeIcon(page, "Todo")).toBeVisible();
  });

  test("the Upload button is at the top of the Dev tab", async ({ page }) => {
    await page.goto("/dev");
    const box = (await page.getByRole("button", { name: "Upload app file" }).boundingBox())!;
    expect(box.y).toBeLessThan(200);
    if (process.env.APPOS_SHOTS_DIR) await page.screenshot({ path: `${process.env.APPOS_SHOTS_DIR}/dev-upload-phone.png` });
  });
});
