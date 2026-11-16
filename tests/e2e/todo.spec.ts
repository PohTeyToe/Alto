import { expect, test } from "@playwright/test";
import { resolve } from "node:path";

const bundle = resolve(import.meta.dirname, "../../examples/todo.wbn");

test("runs the todo bundle, its routes survive reload", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("file-input").setInputFiles(bundle);

  await expect(page).toHaveURL(/\/apps\/[\w-]+$/);
  const frame = page.frameLocator("iframe.app-frame");

  // Rendered from the bundle; todos.json came through fetch().
  await expect(frame.getByText("Drop a bundle into appOS")).toBeVisible();
  const origin = await page.locator(".app-bar code").textContent();
  expect(origin).toMatch(/^http:\/\/[a-z2-7]+\.localhost:10032$/);

  // Lazy route: a separate ES module chunk.
  await frame.getByRole("link", { name: "About" }).click();
  await expect(frame.getByRole("heading", { name: "About" })).toBeVisible();
  await expect(frame.getByText(`Origin: ${origin}`)).toBeVisible();

  // Reload the frame on /about: the service worker serves index.html.
  const appFrame = page.frames().find((f) => f.url().startsWith(origin!))!;
  expect(new URL(appFrame.url()).pathname).toBe("/about");
  await appFrame.evaluate(() => location.reload());
  await expect(frame.getByRole("heading", { name: "About" })).toBeVisible();

  // State written by the app persists on its own origin.
  await frame.getByRole("link", { name: "Todos" }).click();
  await frame.getByLabel("New todo").fill("Written in the sandbox");
  await frame.getByRole("button", { name: "Add" }).click();
  await expect(frame.getByText("Written in the sandbox")).toBeVisible();

  // The dashboard keeps the bundle across a reload of the whole page.
  await page.reload();
  await expect(frame.getByText("Written in the sandbox")).toBeVisible();
  await page.getByRole("link", { name: "← Apps" }).click();
  await expect(page.getByRole("link", { name: "Todo", exact: true })).toBeVisible();
});

test("fetches a bundle from a URL", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Bundle URL").fill("/examples/todo.wbn");
  await page.getByRole("button", { name: "Load" }).click();
  await expect(
    page.frameLocator("iframe.app-frame").getByText("Drop a bundle into appOS"),
  ).toBeVisible();
});
