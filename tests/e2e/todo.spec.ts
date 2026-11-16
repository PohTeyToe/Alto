import { expect, test } from "@playwright/test";
import { dropFile, iconlessBundle, installByDrop, openApp } from "./helpers";

test("runs the todo bundle, its routes survive reload", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("Drag an app file here.")).toBeVisible();
  await installByDrop(page);
  await openApp(page);
  const frame = page.frameLocator("iframe.app-frame");

  // Rendered from the bundle; todos.json came through fetch().
  await expect(frame.getByText("Drop a bundle into appOS")).toBeVisible();

  // The header shows where the app came from; the sandbox origin is only
  // in the tooltip.
  const source = page.locator(".app-bar .app-source");
  await expect(source).toHaveText("todo.wbn");
  const origin = await source.getAttribute("data-sandbox-origin");
  expect(origin).toMatch(/^http:\/\/[a-z2-7]+\.localhost:10032$/);
  await expect(source).toHaveAttribute(
    "title",
    new RegExp(`^Sandbox: ${origin!.replace(/[.]/g, "\\.")}\\nOpened in \\d+ ms`),
  );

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

test("home screen: icon from the manifest, App info and Remove", async ({ page }) => {
  await page.goto("/");
  await installByDrop(page);

  const icon = page.getByRole("link", { name: "Todo", exact: true });
  await expect(icon.locator("img")).toHaveAttribute("src", /^data:image\/svg\+xml;base64,/);

  await icon.click({ button: "right" });
  const menu = page.getByRole("menu", { name: "Todo" });
  await expect(menu.getByRole("menuitem")).toHaveText(["App info", "Move", "Remove"]);
  await menu.getByRole("menuitem", { name: "App info" }).click();

  const info = page.getByRole("dialog", { name: "Todo" });
  await expect(info).toBeVisible();
  await expect(info.getByText("todo.wbn")).toBeVisible();
  await expect(info.getByText(/KB$/)).toBeVisible();
  await expect(info.getByText(/^http:\/\/[a-z2-7]+\.localhost:10032$/)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(info).toBeHidden();

  await icon.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Remove" }).click();
  await expect(icon).toBeHidden();
  await expect(page.getByText("Drag an app file here.")).toBeVisible();
});

test("apps without an icon get a monogram", async ({ page }) => {
  await page.goto("/");
  await dropFile(page, "notes.wbn", iconlessBundle("Notes"));
  const icon = page.getByRole("link", { name: "Notes", exact: true });
  await expect(icon.locator(".monogram")).toHaveText("N");
  await expect(icon.locator("img")).toHaveCount(0);
});

test("dragging a file shows the drop overlay", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => {
    const dt = new DataTransfer();
    dt.items.add(new File(["x"], "a.wbn"));
    window.dispatchEvent(new DragEvent("dragenter", { bubbles: true, cancelable: true, dataTransfer: dt }));
  });
  await expect(page.getByText("Drop to install")).toBeVisible();
});

test("rejects files that are not Web Bundles", async ({ page }) => {
  await page.goto("/");
  await dropFile(page, "notes.txt", new TextEncoder().encode("hi"));
  await expect(page.getByRole("status")).toHaveText(/Only Web Bundles/);
});

test("?install=<url> installs from a URL", async ({ page }) => {
  await page.goto("/?install=/examples/todo.wbn");
  const icon = page.getByRole("link", { name: "Todo", exact: true });
  await expect(icon).toBeVisible();
  await expect(page).toHaveURL(/\/$/);

  const url = "http://localhost:10031/examples/todo.wbn";
  await openApp(page);
  await expect(
    page.frameLocator("iframe.app-frame").getByText("Drop a bundle into appOS"),
  ).toBeVisible();
  await expect(page.locator(".app-bar .app-source")).toHaveText(url);

  await page.getByRole("link", { name: "← Apps" }).click();
  await icon.click({ button: "right" });
  await page.getByRole("menuitem", { name: "App info" }).click();
  await expect(page.getByRole("dialog").getByText(url)).toBeVisible();
});

test("the Docs page documents the install route", async ({ page }) => {
  await page.goto("/docs/app-files");
  await page.getByRole("link", { name: "install Todo" }).click();
  await expect(page.getByRole("link", { name: "Todo", exact: true })).toBeVisible();
});
