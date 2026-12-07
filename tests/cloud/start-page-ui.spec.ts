// A file-based app's start page against the local cloud (src/start, 01-spec/01-app-files.md "Apps and files"): a home
// app's New makes its home file on the host picked in the New dialog; then the home file comes first, marked Home, one
// key away; every file of the app is listed, "Shared" when someone else is in it; a link straight to a file skips the
// page. Device-only apps, the canvas and the filter: tests/e2e/start-page.spec.ts.
//
// APPOS_SHOTS=<dir> also saves the page (desktop and phone, light and dark) there.
import { expect, test, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { appFrame, closeActiveTab, dropFile, newFromStart, openApps, signInToCloud, startPage } from "../e2e/helpers";
import { makeApp, newSigner } from "./apps";
import { Frame, Shell } from "./client";

const uniq = () => Math.random().toString(36).slice(2, 10);
const shots = process.env.APPOS_SHOTS;
const HOUR = 3_600_000;

async function install(page: Page, name: string, swbn: Uint8Array) {
  await page.goto("/");
  await dropFile(page, `${name}.swbn`, swbn);
  await expect(page.getByText(`Added ${name}`)).toBeVisible();
}

async function openFromApps(page: Page, name: string) {
  await (await openApps(page)).getByRole("button", { name, exact: true }).click();
}

/** Puts a live file in this device's IndexedDB, as opening a file here does. */
const putLiveFile = (page: Page, liveFile: Record<string, unknown>) =>
  page.evaluate(
    (g) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open("appos");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const apps = db.transaction("apps").objectStore("apps").getAll();
          apps.onsuccess = () => {
            const app = (apps.result as { id: string; name: string; bundleId: string }[]).find((a) => a.name === g.appName)!;
            const { appName: _, ...rest } = g;
            const put = db.transaction("liveFiles", "readwrite").objectStore("liveFiles").put({ app: app.id, did: app.bundleId, from: "home", createdAt: Date.now(), ...rest });
            put.onsuccess = () => resolve();
            put.onerror = () => reject(put.error);
          };
        };
      }),
    liveFile,
  );

/** Saves what is on screen at a desktop's and a phone's size, light and dark, once `ready` shows. */
async function shoot(page: Page, name: string, ready: () => Promise<void>) {
  if (!shots) return;
  mkdirSync(shots, { recursive: true });
  for (const [form, size] of [
    ["desktop", { width: 1280, height: 800 }],
    ["phone", { width: 390, height: 844 }],
  ] as const) {
    await page.setViewportSize(size);
    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await ready();
      await page.screenshot({ path: join(shots, `${name}-${form}-${scheme}.png`) });
    }
  }
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.emulateMedia({ colorScheme: "light" });
}

test("a home app: New makes its home file; then it comes first, marked Home, and Enter opens it; a link to a file skips the page", { tag: "@e2e" }, async ({ page }) => {
  test.setTimeout(120_000);
  const me = `simon-${uniq()}`;
  const other = `lois-${uniq()}`;
  const description = "Runs a coding agent on a prompt in a fresh repository, and shows what it built: its files, its commits and its output.";
  const bakeoff = await makeApp({ signer: await newSigner(), version: "1.0.0", name: "Bakeoff", description, appos: { home: true, extension: "bakeoff" } });
  await signInToCloud(page, me);
  await install(page, "Bakeoff", bakeoff.swbn);

  // No files yet: New file, and where a new one goes.
  await openFromApps(page, "Bakeoff");
  await expect(page).toHaveURL(/\/apps\/start-[\w-]+$/);
  const start = startPage(page, "Bakeoff");
  await expect(start.getByRole("heading", { name: "Bakeoff" })).toBeVisible();
  await expect(start).toContainText(description);
  await expect(start).toContainText("No files yet. A new one is stored in appOS cloud.");
  await expect(start.getByRole("button", { name: "Open…" })).toHaveCount(0);
  await shoot(page, "start-empty", () => expect(start).toContainText("No files yet."));

  // New: the shell's New dialog; the file made on the cloud, which has none of the app's, is its home file.
  await newFromStart(page, "Bakeoff");
  const home = new URL(page.url()).pathname;
  await expect(appFrame(page).getByText("probe")).toBeVisible();
  const mine = await Frame.open(await Shell.as(me), bakeoff, "1.0.0");
  const listed = (await mine.json("/actors")).body.actors as { id: string; home?: true }[];
  expect(listed).toHaveLength(1);
  expect(listed[0].home).toBe(true);

  // Two more, one with someone else in it, opened here a while ago.
  await Frame.open(await Shell.as(other), bakeoff, "1.0.0");
  const make = async (name: string) => (await mine.json(`/actors/Probe?name=${encodeURIComponent(name)}`, { method: "POST" })).body.id as string;
  const [sudoku, landing] = [await make("sudoku-run"), await make("landing-page")];
  await mine.json(`/actor/${landing}/_members`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ user: other, role: "editor" }) });
  await putLiveFile(page, { id: "g-sudoku", kind: "cloud", actor: sudoku, title: "sudoku-run", appName: "Bakeoff", openedAt: Date.now() - 26 * HOUR });
  await putLiveFile(page, { id: "g-landing", kind: "cloud", actor: landing, title: "landing-page", appName: "Bakeoff", openedAt: Date.now() - 5 * 24 * HOUR });

  // Its tab closed, the app opens on the start page: the home file first in each list, marked Home, with focus.
  await closeActiveTab(page);
  await openFromApps(page, "Bakeoff");
  await expect(page).toHaveURL(/\/apps\/start-[\w-]+$/);
  const recent = start.getByRole("list", { name: "Recent" }).getByRole("button");
  const all = start.getByRole("list", { name: "All files" }).getByRole("button");
  await expect(recent).toHaveCount(3);
  await expect(recent.locator(".start-row-name")).toHaveText(["Bakeoff", "sudoku-run", "landing-page"]);
  await expect(recent.first()).toContainText("Home");
  await expect(recent.first()).toContainText("now");
  await expect(recent.nth(1)).toContainText("1d");
  await expect(all.locator(".start-row-name")).toHaveText(["Bakeoff", "landing-page", "sudoku-run"]);
  await expect(all.first()).toContainText("Home");
  await expect(all.nth(1)).toContainText("appOS cloud · Shared");
  await expect(all.nth(2)).not.toContainText("Shared");
  await expect(start.getByRole("button", { name: "Open…" })).toBeVisible();
  await expect(recent.first()).toBeFocused();
  await shoot(page, "start-home", () => expect(all).toHaveCount(3));
  await recent.first().focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`${home}$`));

  // A link straight to a file opens it: no start page.
  await page.goto("/");
  await page.evaluate(() => localStorage.removeItem("appos:tabs"));
  await page.goto("/apps/g-sudoku");
  await expect(appFrame(page).getByText("probe")).toBeVisible();
  await expect(page.locator(".start-pane")).toHaveCount(0);
  await shoot(page, "deep-link", () => expect(appFrame(page).getByText("probe")).toBeVisible());
});

test("an app with files: Recent and All files, no Home; Open… is the shell's Open dialog", { tag: "@e2e" }, async ({ page }) => {
  test.setTimeout(120_000);
  const me = `ada-${uniq()}`;
  const markdown = await makeApp({ signer: await newSigner(), version: "1.0.0", name: "Markdown", description: "Markdown documents, one per file.", appos: { extension: "md" } });
  const mine = await Frame.open(await Shell.as(me), markdown, "1.0.0");
  const make = async (name: string) => (await mine.json(`/actors/Probe?name=${encodeURIComponent(name)}`, { method: "POST" })).body.id as string;
  const ids = [await make("Plan"), await make("Groceries"), await make("Q4 review")];
  await signInToCloud(page, me);
  await install(page, "Markdown", markdown.swbn);
  await putLiveFile(page, { id: "g-plan", kind: "cloud", actor: ids[0], title: "Plan", appName: "Markdown", openedAt: Date.now() - 2 * HOUR });
  await putLiveFile(page, { id: "g-q4", kind: "cloud", actor: ids[2], title: "Q4 review", appName: "Markdown", openedAt: Date.now() - 20 * 60_000 });

  await openFromApps(page, "Markdown");
  const start = startPage(page, "Markdown");
  const recent = start.getByRole("list", { name: "Recent" }).getByRole("button");
  const all = start.getByRole("list", { name: "All files" }).getByRole("button");
  await expect(recent.locator(".start-row-name")).toHaveText(["Q4 review", "Plan"]);
  await expect(all.locator(".start-row-name")).toHaveText(["Groceries", "Plan", "Q4 review"]);
  await expect(start.locator(".start-home")).toHaveCount(0);
  await expect(recent.first()).toBeFocused();
  await shoot(page, "start-files", () => expect(all).toHaveCount(3));

  // Open…: the shell's Open dialog; the file picked there opens in this tab.
  await start.getByRole("button", { name: "Open…" }).click();
  const open = page.getByRole("dialog", { name: "Open in Markdown" });
  await open.getByRole("button", { name: "Groceries on appOS cloud" }).click();
  await expect(page).toHaveURL(/\/apps\/(?!start-)[\w-]+$/);
  await expect(appFrame(page).getByText("probe")).toBeVisible();
  await expect(page.locator(".app-tabs .app-tab")).toHaveCount(1);
  expect(await page.evaluate(() => localStorage.getItem("appos:tabs"))).not.toContain("start-");
  // Its tab has the name the dialog showed, not a number.
  await expect(page.locator(".app-tabs .app-tab.active")).toContainText("Groceries");
});
