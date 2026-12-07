import { expect, test, type Page } from "@playwright/test";
import { BundleBuilder } from "wbn";
import { ACTIVE_FRAME, appFrame, closeActiveTab, dropFile, goHome, homeIcon, homeTab, iconlessBundle, installByDrop, openMenu, clickApp, openApps } from "./helpers";

const SHOTS = process.env.APPOS_SHOTS_DIR;

/** A notes app: a textarea and a tall page, nothing saved to storage. */
function notesBundle() {
  const html = `<!doctype html><title>Notes</title><meta name="color-scheme" content="light dark">
<body style="margin:0;font:14px system-ui">
<textarea aria-label="Note" style="width:90%;height:120px;margin:16px"></textarea>
<div style="height:3000px"></div>
<script>window.__bootedAt = Math.random();</script>
</body>`;
  const b = new BundleBuilder("b2");
  b.addExchange("/", 200, { "content-type": "text/html; charset=utf-8" }, html);
  b.setPrimaryURL("/");
  return b.createBundle();
}

const tabs = (page: Page) => page.getByRole("tab");
const tab = (page: Page, name: string) => page.getByRole("tab").filter({ hasText: name });

async function open(page: Page, name: string) {
  await clickApp(page, name);
  await expect(tab(page, name)).toHaveAttribute("aria-selected", "true");
}

test("opened apps become tabs that keep their state, close, and come back after a reload", async ({ page }) => {
  await page.goto("/");
  await dropFile(page, "notes.wbn", notesBundle());
  await openApps(page);
  await expect(homeIcon(page, "Notes")).toBeVisible();
  await installByDrop(page);

  // Open Notes, type, scroll.
  await open(page, "Notes");
  const notes = appFrame(page);
  await notes.getByLabel("Note").fill("Typed before switching");
  const notesFrame = page.locator(`.app-pane iframe[title="Notes"]`);
  const handle = await (await notesFrame.elementHandle())!.contentFrame();
  await handle!.evaluate(() => window.scrollTo(0, 600));
  const booted = await handle!.evaluate(() => (window as unknown as { __bootedAt: number }).__bootedAt);

  // Open Todo from the home screen: two tabs, Todo selected.
  await goHome(page);
  await open(page, "Todo");
  await expect(tabs(page)).toHaveCount(2);
  await expect(appFrame(page).getByText("Drop a bundle into appOS")).toBeVisible();
  // Both apps' frames are alive; only one shows.
  await expect(page.locator(".app-pane iframe.app-frame")).toHaveCount(2);
  await expect(page.locator(`.app-pane.active iframe[title="Todo"]`)).toBeVisible();
  await expect(notesFrame).toBeHidden();

  // Back to Notes through its tab: same document, text and scroll intact.
  await tab(page, "Notes").getByRole("link").click();
  await expect(page).toHaveURL(/\/apps\/[\w-]+$/);
  await expect(appFrame(page).getByLabel("Note")).toHaveValue("Typed before switching");
  expect(await handle!.evaluate(() => (window as unknown as { __bootedAt: number }).__bootedAt)).toBe(booted);
  expect(await handle!.evaluate(() => window.scrollY)).toBe(600);

  // Dev and back: still alive.
  await (await openMenu(page)).getByRole("menuitem", { name: "Dev" }).click();
  await expect(page).toHaveURL(/\/dev$/);
  await expect(page.locator(".app-host")).not.toHaveClass(/active/);
  await tab(page, "Notes").getByRole("link").click();
  await expect(appFrame(page).getByLabel("Note")).toHaveValue("Typed before switching");

  // Reload: both tabs return, the apps reload (typed text is gone).
  await page.reload();
  await expect(tabs(page)).toHaveCount(2);
  await expect(tab(page, "Notes")).toHaveAttribute("aria-selected", "true");
  await expect(appFrame(page).getByLabel("Note")).toHaveValue("");

  // Close Notes: its tab and frame go, Todo is selected.
  await closeActiveTab(page);
  await expect(tabs(page)).toHaveCount(1);
  await expect(tab(page, "Todo")).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".app-pane iframe.app-frame")).toHaveCount(1);
  await expect(appFrame(page).getByText("Drop a bundle into appOS")).toBeVisible();

  // Closing the last tab goes home.
  await closeActiveTab(page);
  await expect(tabs(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/$/);
  await page.reload();
  await expect(tabs(page)).toHaveCount(0);
});

test("/apps/:id selects that tab; the system tabs stay separate", async ({ page }) => {
  await page.goto("/");
  await dropFile(page, "a.wbn", iconlessBundle("Alpha"));
  await dropFile(page, "b.wbn", iconlessBundle("Beta"));
  await openApps(page);
  await expect(homeIcon(page, "Beta")).toBeVisible();
  await open(page, "Alpha");
  const alphaUrl = page.url();
  await goHome(page);
  await open(page, "Beta");
  await page.goto(alphaUrl);
  await expect(tab(page, "Alpha")).toHaveAttribute("aria-selected", "true");
  await expect(tab(page, "Beta")).toHaveAttribute("aria-selected", "false");
  // appOS's own tab, then the app tabs; nothing else in the header.
  await expect(page.locator(".header > *")).toHaveCount(2);
  await expect(homeTab(page)).toBeVisible();
  await expect(page.getByRole("tablist", { name: "Open apps" }).getByRole("tab")).toHaveCount(2);
});

test("at most 8 tabs: opening a ninth closes the least recently used", async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto("/");
  const names = Array.from({ length: 9 }, (_, i) => `App ${i + 1}`);
  for (const name of names) await dropFile(page, `${name}.wbn`, iconlessBundle(name));
  await openApps(page);
  await expect(homeIcon(page, "App 9")).toBeVisible();
  for (const name of names.slice(0, 8)) {
    await goHome(page);
    await open(page, name);
  }
  // Touch App 1 again, so App 2 is now the least recently used.
  await tab(page, "App 1").getByRole("link").click();
  await goHome(page);
  await open(page, "App 9");
  await expect(tabs(page)).toHaveCount(8);
  await expect(tab(page, "App 2")).toHaveCount(0);
  await expect(tab(page, "App 1")).toHaveCount(1);
  await expect(page.locator(".app-pane")).toHaveCount(8);
});

test("removing an app closes its tab", async ({ page }) => {
  await page.goto("/");
  await dropFile(page, "a.wbn", iconlessBundle("Gone"));
  await open(page, "Gone");
  await goHome(page);
  await clickApp(page, "Gone", { button: "right" });
  await page.getByRole("menuitem", { name: "Remove" }).click();
  await page.getByRole("alertdialog", { name: "Remove Gone?" }).getByRole("button", { name: "Remove" }).click();
  await expect(tabs(page)).toHaveCount(0);
  await expect(page.locator(".app-pane")).toHaveCount(0);
});

test.describe("phone width", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("tabs scroll sideways; the header never overflows the page", async ({ page }) => {
    await page.goto("/");
    const names = ["Notes", "Weather", "Calendar", "Mail", "Photos"];
    for (const name of names) await dropFile(page, `${name}.wbn`, iconlessBundle(name));
    await openApps(page);
    await expect(homeIcon(page, "Photos")).toBeVisible();
    for (const name of names) {
      await goHome(page);
      await open(page, name);
    }
    const sizes = await page.evaluate(() => {
      const header = document.querySelector(".header")!;
      const strip = document.querySelector(".app-tabs")!;
      return {
        page: document.documentElement.scrollWidth,
        viewport: innerWidth,
        header: header.getBoundingClientRect().right,
        strip: strip.scrollWidth,
        stripClient: strip.clientWidth,
      };
    });
    expect(sizes.page).toBeLessThanOrEqual(sizes.viewport);
    expect(sizes.header).toBeLessThanOrEqual(sizes.viewport);
    expect(sizes.strip).toBeGreaterThan(sizes.stripClient);
    // The selected tab was scrolled into view.
    await expect(tab(page, "Photos")).toBeInViewport();
    await expect(page.locator(ACTIVE_FRAME)).toBeVisible();
    const box = (await tab(page, "Photos").boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/tabs-phone.png` });
  });
});

test("desktop screenshot with tabs", async ({ page }) => {
  test.skip(!SHOTS, "set APPOS_SHOTS_DIR to save screenshots");
  await page.goto("/");
  await dropFile(page, "notes.wbn", notesBundle());
  await installByDrop(page);
  await open(page, "Notes");
  await goHome(page);
  await open(page, "Todo");
  await expect(appFrame(page).getByText("Drop a bundle into appOS")).toBeVisible();
  await page.waitForTimeout(3500); // let the install toast fade
  await page.screenshot({ path: `${SHOTS}/tabs-desktop.png` });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.screenshot({ path: `${SHOTS}/tabs-desktop-dark.png` });
});

/** Opens three iconless apps as tabs: Red, Green, Blue. */
async function threeTabs(page: Page) {
  await page.goto("/");
  for (const name of ["Red", "Green", "Blue"]) await dropFile(page, `${name}.wbn`, iconlessBundle(name));
  await openApps(page);
  await expect(homeIcon(page, "Blue")).toBeVisible();
  for (const name of ["Red", "Green", "Blue"]) {
    await goHome(page);
    await open(page, name);
  }
}

const st0 = (box: { x: number }) => box.x;

const tabNames = (page: Page) => page.locator(".app-tabs .app-tab .app-tab-name").allTextContents();

async function centerOf(page: Page, name: string) {
  const box = (await tab(page, name).boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test("dragging a tab reorders the app tabs; system tabs stay put; the order survives reload", async ({ page }) => {
  await threeTabs(page);
  expect(await tabNames(page)).toEqual(["Red", "Green", "Blue"]);
  const strip = page.locator(".app-tabs");
  const blue = tab(page, "Blue");
  const from = await centerOf(page, "Blue");
  const red = (await tab(page, "Red").boundingBox())!;
  const blueStart = (await blue.boundingBox())!;
  // Blue's left edge 20px right of the first slot: nearest slot is still the
  // first, so the release has a 20px glide.
  const to = { x: from.x + (red.x + 20 - blueStart.x), y: from.y };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= 16; i++) {
    // Wander up and down too: the tab must only move sideways.
    const y = from.y + (i % 2 ? 60 : -30);
    await page.mouse.move(from.x + ((to.x - from.x) * i) / 16, y);
    const t = (await blue.boundingBox())!;
    const st = (await strip.boundingBox())!;
    expect(t.y, "no vertical offset").toBeCloseTo(red.y, 0);
    expect(t.x).toBeGreaterThanOrEqual(st.x - 0.5);
    expect(t.x + t.width).toBeLessThanOrEqual(st.x + st.width + 0.5);
    expect(t.y).toBeGreaterThanOrEqual(st.y - 0.5);
    expect(t.y + t.height).toBeLessThanOrEqual(st.y + st.height + 0.5);
  }
  await expect(page.locator(".app-tabs.reordering")).toHaveCount(1);
  // Dragging past the first tab is clamped at the first slot.
  await page.mouse.move(st0(red) - 200, from.y);
  const clamped = (await blue.boundingBox())!;
  expect(clamped.x).toBeGreaterThanOrEqual(red.x - 0.5);
  await page.mouse.move(to.x, from.y);

  // Sample Blue's left edge every frame across the release.
  await page.evaluate(() => {
    const w = window as unknown as { __xs: number[] };
    w.__xs = [];
    const t0 = performance.now();
    const sample = () => {
      const blueTab = [...document.querySelectorAll<HTMLElement>(".app-tabs .app-tab")].find((t) => t.textContent?.includes("Blue"))!;
      w.__xs.push(blueTab.getBoundingClientRect().left);
      if (performance.now() - t0 < 700) requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  });
  const atRelease = (await blue.boundingBox())!.x;
  await page.mouse.up();
  await page.waitForTimeout(800);
  expect(await tabNames(page)).toEqual(["Blue", "Red", "Green"]);
  const xs = await page.evaluate(() => (window as unknown as { __xs: number[] }).__xs);
  const final = (await blue.boundingBox())!.x;
  expect(Math.abs(final - red.x)).toBeLessThan(1);
  const travel = Math.abs(atRelease - final);
  expect(travel, "the release leaves the tab off its slot, so there is a glide to check").toBeGreaterThan(3);
  const steps = xs.slice(1).map((x, i) => Math.abs(x - xs[i]));
  // A smooth glide: no frame moves more than a fraction of the distance.
  expect(Math.max(...steps), `per-frame steps ${steps.map((d) => d.toFixed(1)).join(" ")}`).toBeLessThanOrEqual(
    Math.max(4, travel * 0.45),
  );
  expect(xs.at(-1)).toBeCloseTo(final, 0);
  expect(await tabNames(page)).toEqual(["Blue", "Red", "Green"]);
  // The drag didn't select anything new: Blue was and is selected.
  await expect(tab(page, "Blue")).toHaveAttribute("aria-selected", "true");
  await expect(homeTab(page)).toBeVisible();

  // A plain click still selects.
  await tab(page, "Green").getByRole("link").click();
  await expect(tab(page, "Green")).toHaveAttribute("aria-selected", "true");

  await page.reload();
  await expect(tab(page, "Blue")).toBeVisible();
  expect(await tabNames(page)).toEqual(["Blue", "Red", "Green"]);
});

test.describe("touch reorder", () => {
  test.use({ viewport: { width: 390, height: 760 }, hasTouch: true, isMobile: true });

  test("hold a tab, then drag it", async ({ page }) => {
    await threeTabs(page);
    const cdp = await page.context().newCDPSession(page);
    const send = (type: "touchStart" | "touchMove" | "touchEnd", points: { x: number; y: number }[]) =>
      cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points });
    await page.locator(".app-tabs").evaluate((el) => (el.scrollLeft = 0));
    const from = await centerOf(page, "Red");
    const to = await centerOf(page, "Green");
    await send("touchStart", [from]);
    await page.waitForTimeout(550);
    await expect(page.locator(".app-tab.is-lifted")).toHaveCount(1);
    for (let i = 1; i <= 12; i++) await send("touchMove", [{ x: from.x + ((to.x + 10 - from.x) * i) / 12, y: from.y }]);
    await expect(page.locator(".app-tabs.reordering")).toHaveCount(1);
    await send("touchEnd", []);
    await expect(page.locator(".app-tabs.reordering")).toHaveCount(0);
    expect(await tabNames(page)).toEqual(["Green", "Red", "Blue"]);
    await expect(tab(page, "Blue")).toHaveAttribute("aria-selected", "true");
  });
});

test("going Home while an app is still loading stays Home: its first location report doesn't take the URL back", async ({ page }) => {
  await page.goto("/");
  for (const name of ["Red", "Green", "Blue"]) await dropFile(page, `${name}.wbn`, iconlessBundle(name));
  await openApps(page);
  // A slow machine (CI): the app's page reports where it is after the person has left it.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 8 });
  for (const name of ["Red", "Green", "Blue"]) {
    await open(page, name);
    await homeTab(page).click();
    await expect(page.locator(".home-tab")).toHaveClass(/active/);
    await page.waitForTimeout(1500);
    expect(new URL(page.url()).pathname).toBe("/");
  }
});

test("with reduced motion a dropped tab snaps into place", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await threeTabs(page);
  const blue = tab(page, "Blue");
  const from = await centerOf(page, "Blue");
  const red = (await tab(page, "Red").boundingBox())!;
  const start = (await blue.boundingBox())!;
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(from.x + ((red.x + 20 - start.x) * i) / 10, from.y);
  await page.mouse.up();
  // Settled in the very next frames: no glide.
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  expect(Math.abs((await blue.boundingBox())!.x - red.x)).toBeLessThan(1);
  expect(await tabNames(page)).toEqual(["Blue", "Red", "Green"]);
});
