import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { activeTab, appFrame, goHome, homeIcon, openApps, clickApp, appsSheet } from "./helpers";

// The built-in App Store (src/store): lists public/apps/catalog.json, and its
// Open opens an app at once, served by the store's host by range reads: nothing
// is downloaded (src/lib/hosted.ts). DID documents are stood in for, as in
// docs.spec.ts.

const ROOT = resolve(import.meta.dirname, "../..");
/** The apps the store lists, in its order: the catalog it reads (public/apps/catalog.json). */
const CATALOG = (JSON.parse(readFileSync(join(ROOT, "public/apps/catalog.json"), "utf8")) as { apps: { name: string }[] }).apps.map((a) => a.name);
const DOCS_DID = "did:web:simonfarshid.com:apps:docs";
const SHOTS = process.env.APPOS_SHOTS_DIR;

async function mockDocsDid(page: Page) {
  const doc = JSON.parse(readFileSync(join(ROOT, "apps/docs/did.json"), "utf8"));
  await page.route(
    (url) => url.pathname === "/__appos/did" && url.searchParams.get("id") === DOCS_DID,
    (route) => route.fulfill({ json: doc, headers: { "cache-control": "no-store" } }),
  );
}

async function openStore(page: Page) {
  await clickApp(page, "App Store");
  await expect(page).toHaveURL(/\/apps\/store$/);
  const store = page.locator(".app-pane.active.store-pane");
  await expect(store.getByRole("heading", { level: 1, name: "App Store" })).toBeVisible();
  return store;
}

test("the App Store is in Apps, and opens Docs from its host without downloading it", async ({ page }) => {
  await mockDocsDid(page);
  // Every read of a store bundle: by range only, never the whole file.
  const reads: { path: string; range: string | null }[] = [];
  page.context().on("request", (r) => {
    const u = new URL(r.url());
    if (u.pathname.startsWith("/apps/docs/") && u.pathname.endsWith(".swbn")) reads.push({ path: u.pathname, range: r.headers()["range"] ?? null });
  });
  await page.goto("/");
  await openApps(page);
  await expect(homeIcon(page, "App Store")).toBeVisible();
  const store = await openStore(page);
  await expect(activeTab(page)).toContainText("App Store");
  const list = store.getByRole("list", { name: "Apps" });
  await expect(list.getByRole("listitem")).toHaveCount(CATALOG.length);
  await expect(list.locator(".store-name")).toHaveText(CATALOG);
  await expect(store.getByRole("button", { name: "Open Draw" })).toBeVisible();
  await expect(store.getByRole("button", { name: /^Get / })).toHaveCount(0);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/store-desktop.png` });

  await store.getByRole("button", { name: "Open Docs" }).click();
  await expect(page).toHaveURL(/\/apps\/[\w-]+$/);
  await expect(page).not.toHaveURL(/\/apps\/store$/);
  await expect(appFrame(page).getByRole("heading", { level: 1, name: "App files" })).toBeVisible();
  // Its newest build, read by range from the store, never downloaded whole.
  expect(reads.length).toBeGreaterThan(0);
  expect(reads.every((r) => r.path === "/apps/docs/docs-0.0.3-11.swbn" && /^bytes=\d+-\d+$/.test(r.range ?? ""))).toBe(true);
  // In your apps, with its feed, like any app from its release; no bytes kept here.
  const docs = await page.evaluate(async () => {
    const { getApp, listApps } = (await import("/src/lib/apps.ts" as string)) as typeof import("../../src/lib/apps");
    const a = (await listApps()).find((x) => x.name === "Docs")!;
    const full = (await getApp(a.id))!;
    return { updateUrl: a.updateUrl, bundleUrl: a.bundleUrl, bytes: full.bundle.byteLength, version: a.version, build: a.build };
  });
  expect(docs).toEqual({
    updateUrl: "https://appos.assistant-ui.workers.dev/apps/docs/updates.json",
    bundleUrl: expect.stringMatching(/\/apps\/docs\/docs-0\.0\.3-11\.swbn$/),
    bytes: 0,
    version: "0.0.3",
    build: 11,
  });
  // It is in Apps, and the App Store after it; the store says it's here.
  await openApps(page);
  await expect(homeIcon(page, "Docs")).toBeVisible();
  await expect(appsSheet(page).locator(":scope > li").last()).toHaveAttribute("data-id", "store");
  await homeIcon(page, "App Store").click();
  await expect(store.locator('.store-row[data-app="did:web:simonfarshid.com:apps:docs"] .store-meta')).toContainText("In your apps");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/store-after-open.png` });

  // Its sandbox kept what it checked: with no network, it opens again.
  await page.context().setOffline(true);
  await clickApp(page, "Docs");
  await expect(appFrame(page).getByRole("heading", { level: 1, name: "App files" })).toBeVisible();
  await page.context().setOffline(false);
});

test("an install link opens the app from its host, and the store opens it as it is", async ({ page }) => {
  await mockDocsDid(page);
  await page.goto(`/?install=${encodeURIComponent("/apps/docs/docs.swbn")}`);
  // The install link opens it.
  await expect(page).toHaveURL(/\/apps\/[\w-]+$/);
  await expect(appFrame(page).getByRole("heading", { level: 1, name: "App files" })).toBeVisible();
  const before = await page.evaluate(async () => {
    const { listApps } = (await import("/src/lib/apps.ts" as string)) as typeof import("../../src/lib/apps");
    return (await listApps()).filter((x) => x.name === "Docs").map((a) => ({ id: a.id, bundleUrl: a.bundleUrl }));
  });
  expect(before).toEqual([{ id: expect.any(String), bundleUrl: expect.stringMatching(/\/apps\/docs\/docs\.swbn$/) }]);
  await openApps(page);
  await expect(homeIcon(page, "Docs")).toBeVisible();
  const store = await openStore(page);
  await expect(store.locator('.store-row[data-app="did:web:simonfarshid.com:apps:docs"] .store-meta')).toContainText("In your apps");
  await store.getByRole("button", { name: "Open Docs" }).click();
  await expect(appFrame(page).getByRole("heading", { level: 1, name: "App files" })).toBeVisible();
  // The same app: no second copy.
  const after = await page.evaluate(async () => {
    const { listApps } = (await import("/src/lib/apps.ts" as string)) as typeof import("../../src/lib/apps");
    return (await listApps()).filter((x) => x.name === "Docs").map((a) => a.id);
  });
  expect(after).toEqual([before[0]!.id]);
});

test("an app installed from its bundle stays as it is, and the store opens it", async ({ page }) => {
  await mockDocsDid(page);
  await page.goto("/");
  // As installed before apps were served by their hosts: the whole bundle, kept here.
  const id = await page.evaluate(async () => {
    const { fetchBundle, installBundle } = (await import("/src/lib/apps.ts" as string)) as typeof import("../../src/lib/apps");
    return (await installBundle(await fetchBundle("/apps/docs/docs-0.0.3-11.swbn"), { kind: "url", value: "/apps/docs/docs-0.0.3-11.swbn" })).id;
  });
  const store = await openStore(page);
  await store.getByRole("button", { name: "Open Docs" }).click();
  await expect(appFrame(page).getByRole("heading", { level: 1, name: "App files" })).toBeVisible();
  const kept = await page.evaluate(async (appId) => {
    const { getApp } = (await import("/src/lib/apps.ts" as string)) as typeof import("../../src/lib/apps");
    const a = (await getApp(appId))!;
    return { bundleUrl: a.bundleUrl, bytes: a.bundle.byteLength > 0 };
  }, id);
  expect(kept).toEqual({ bundleUrl: undefined, bytes: true });
});

test("the App Store fits a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const store = await openStore(page);
  await expect(store.locator(".store-row")).toHaveCount(CATALOG.length);
  // No sideways scroll, and every button whole on screen once scrolled to (the list is longer than a phone).
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  for (const b of await store.locator(".store-get").all()) {
    await b.scrollIntoViewIfNeeded();
    await expect(b).toBeInViewport({ ratio: 1 });
  }
  if (SHOTS) {
    await page.screenshot({ path: `${SHOTS}/store-phone.png` });
    await page.emulateMedia({ colorScheme: "dark" });
    await page.screenshot({ path: `${SHOTS}/store-phone-dark.png` });
  }
});
