// The App Store on the hosted dashboard (wrangler dev, mock accounts): hidden
// signed out and for anyone without an @assistant-ui.com account, there for
// those, and Riff opens from it. alice signs in as alice@assistant-ui.com; bob
// has another email; carol is in the assistant-ui organization with another
// email, which isn't enough (mock-accounts.ts).
import { expect, test, type Page } from "@playwright/test";
import { appFrame, clickApp, goHome, signInToCloud } from "../e2e/helpers";

/** The App Store on Home (goes Home first). */
const storeIcon = async (page: Page) => (await goHome(page), page.locator(".home").getByRole("button", { name: "App Store", exact: true }));

const signIn = signInToCloud;

const RIFF = "did:key:z6MkvtRyWNF8kyho8pikh4n4vaAnPxyFMHjymGKNYgdYjXFx";

test("signed out, Home has no App Store", { tag: "@e2e" }, async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".home")).toBeVisible();
  // Let the catalog check settle.
  expect((await page.waitForResponse((r) => r.url().endsWith("/apps/catalog.json"))).status()).toBe(401);
  await expect(await storeIcon(page)).toHaveCount(0);
});

for (const who of ["bob", "carol"]) {
  test(`without an assistant-ui.com account (${who}), Home has no App Store and the catalog is refused`, { tag: "@e2e" }, async ({ page }) => {
    await signIn(page, who);
    await page.reload();
    const res = await page.waitForResponse((r) => r.url().endsWith("/apps/catalog.json"));
    expect(res.status()).toBe(403);
    await expect(await storeIcon(page)).toHaveCount(0);
    // Store-only apps are refused too; install links to public apps still work.
    expect((await page.request.get("/apps/indexical/updates.json")).status()).toBe(403);
    expect((await page.request.get("/apps/docs/updates.json")).status()).toBe(200);
  });
}

test("an assistant-ui.com account sees the App Store, with Indexical, and opens Riff", { tag: "@e2e" }, async ({ page }) => {
  await signIn(page, "alice");
  await expect(await storeIcon(page)).toBeVisible();
  await (await storeIcon(page)).click();
  const store = page.locator(".app-pane.active.store-pane");
  const riff = store.locator(".store-row", { hasText: "Riff" });
  await expect(riff).toBeVisible();
  await expect(riff).toContainText("Settings → AI & voice");
  await expect(store.locator(".store-row", { hasText: "Indexical" })).toBeVisible();
  // Store-only, but its feed lists its builds by hash, public: Open reads the newest by range from there, with no
  // sign-in, and never downloads it or touches its members-only folder.
  const reads: { path: string; range: string | null }[] = [];
  page.context().on("request", (r) => {
    const u = new URL(r.url());
    if (u.pathname.endsWith(".swbn") || u.pathname.startsWith("/api/cloud/bundles/")) reads.push({ path: u.pathname, range: r.headers()["range"] ?? null });
  });
  await store.getByRole("button", { name: "Open Riff" }).click();
  await expect(page).toHaveURL(/\/apps\/(?!store$)[\w-]+$/, { timeout: 30_000 });
  await expect(appFrame(page).locator("body *").first()).toBeVisible({ timeout: 30_000 });
  const newest = `/api/cloud/bundles/${encodeURIComponent(RIFF)}/`;
  expect(reads.length).toBeGreaterThan(0);
  expect(reads.every((r) => r.path.startsWith(newest) && /^bytes=\d+-\d+$/.test(r.range ?? "")), JSON.stringify(reads)).toBe(true);
  await (await storeIcon(page)).click();
  await expect(riff.locator(".store-meta")).toContainText("In your apps");
});

// Riff's builds name their feed on appOS's old address, whose store folders answer only a member's sign-in, and
// the sign-in is on app-os (AUI-697). The test dashboard stands in for app-os (the __apposMovedTo hook): the
// check reads the feed from it, signed in, where an unsigned request through the sandbox got 401.
test("Riff from the store checks for updates against this dashboard, signed in, though its build names the old address", { tag: "@e2e" }, async ({ page }) => {
  await page.addInitScript(() => {
    (globalThis as { __apposMovedTo?: string }).__apposMovedTo = location.origin;
  });
  await signIn(page, "alice");
  await (await storeIcon(page)).click();
  const store = page.locator(".app-pane.active.store-pane");
  await store.getByRole("button", { name: "Open Riff" }).click();
  await expect(page).toHaveURL(/\/apps\/(?!store$)[\w-]+$/, { timeout: 30_000 });
  await clickApp(page, "Riff", { button: "right" });
  await page.getByRole("menuitem", { name: "App info" }).click();
  const info = page.getByRole("dialog", { name: "Riff" });
  await expect(info.getByText("https://appos.assistant-ui.workers.dev/apps/riff/updates.json")).toBeVisible();
  const origin = new URL(page.url()).origin;
  const proxied: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/__appos/fetch-update")) proxied.push(r.url());
  });
  const feed = page.waitForResponse((r) => r.url() === `${origin}/apps/riff/updates.json`);
  await info.getByRole("button", { name: "Check for updates" }).click();
  expect((await feed).status()).toBe(200);
  await expect(info.getByTestId("update-status")).toHaveText(/up to date/);
  expect(proxied).toEqual([]);
});
