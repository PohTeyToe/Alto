import { devices, expect, test, type Page } from "@playwright/test";
import { BundleBuilder } from "wbn";
import { appFrame, dropFile, homeIcon, installByDrop, openApp } from "./helpers";

// iPhone Safari (WebKit): the document never scrolls. Pages scroll inside
// .main and apps inside their frames, so the header stays put when Safari's
// bars show and hide, on swipes, and when the keyboard opens for a field.

const { userAgent, viewport, deviceScaleFactor, isMobile, hasTouch } = devices["iPhone 15"];
test.use({ userAgent, viewport, deviceScaleFactor, isMobile, hasTouch });

/** The document's scroll offset and the header's top edge. */
async function pinned(page: Page) {
  return page.evaluate(() => ({
    scrollTop: document.scrollingElement!.scrollTop,
    scrollY: window.scrollY,
    headerTop: document.querySelector(".header")!.getBoundingClientRect().top,
    canScroll: document.scrollingElement!.scrollHeight > document.scrollingElement!.clientHeight,
  }));
}

/** Screenshots for a visual check when APPOS_SHOTS_DIR is set. */
async function shot(page: Page, name: string) {
  if (process.env.APPOS_SHOTS_DIR) await page.screenshot({ path: `${process.env.APPOS_SHOTS_DIR}/${name}.png` });
}

async function expectPinned(page: Page) {
  // Scroll fixes run on the scroll event; give them a frame.
  await page.evaluate(() => new Promise(requestAnimationFrame));
  expect(await pinned(page)).toEqual({ scrollTop: 0, scrollY: 0, headerTop: 0, canScroll: false });
}

/** Every way a test can move the document: script, wheel and swipe-like
 * scrollIntoView of the page's bottom. */
async function tryToScroll(page: Page) {
  await page.evaluate(() => {
    window.scrollTo(0, 400);
    document.scrollingElement!.scrollTop = 400;
  });
  await page.mouse.move(viewport.width / 2, viewport.height / 2);
  await page.mouse.wheel(0, 600).catch(() => {});
  await page.evaluate(() => document.querySelector(".main")?.lastElementChild?.scrollIntoView());
}

/** A tall app with a text field at the bottom, to scroll and type in. */
function tallBundle(title = "Tall"): Uint8Array {
  const rows = Array.from({ length: 80 }, (_, i) => `<p>Row ${i + 1}</p>`).join("");
  const html = `<!doctype html><title>${title}</title><body>${rows}<input aria-label="Last field"></body>`;
  const b = new BundleBuilder("b2");
  b.addExchange("/", 200, { "content-type": "text/html; charset=utf-8" }, html);
  b.setPrimaryURL("/");
  return b.createBundle();
}

test("the home screen, Dev and Docs scroll inside the shell, not the document", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".home")).toBeVisible();
  for (const name of ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K", "L", "M"]) {
    await dropFile(page, `${name}.wbn`, tallBundle(name));
  }
  await expect(homeIcon(page, "M")).toBeVisible();
  await expectPinned(page);
  await tryToScroll(page);
  await expectPinned(page);
  await shot(page, "iphone-home");

  for (const path of ["/dev", "/docs/signing"]) {
    await page.goto(path);
    await tryToScroll(page);
    await expectPinned(page);
    await shot(page, `iphone-${path.split("/")[1]}`);
  }
  // Docs pages scroll in .main.
  const scrolled = await page.locator(".main").evaluate((el) => {
    el.scrollTop = 300;
    return el.scrollTop;
  });
  expect(scrolled).toBeGreaterThan(0);
  await expectPinned(page);
});

test("an open app scrolls in its frame; typing at its bottom keeps the header", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".home")).toBeVisible();
  await dropFile(page, "tall.wbn", tallBundle());
  await expect(homeIcon(page, "Tall")).toBeVisible();
  await openApp(page, "Tall");
  const frame = appFrame(page);
  await expect(frame.getByText("Row 80")).toBeAttached();

  await tryToScroll(page);
  await expectPinned(page);

  // Inside the app: its own document scrolls.
  await frame.locator("body").evaluate(() => window.scrollTo(0, 800));
  expect(await frame.locator("body").evaluate(() => window.scrollY)).toBeGreaterThan(0);
  await expectPinned(page);

  // Focus and type in the field at the app's bottom.
  await frame.getByLabel("Last field").tap();
  await frame.getByLabel("Last field").fill("hello");
  await expectPinned(page);
  await shot(page, "iphone-app");

  // The frame fills the space below the header, to the bottom.
  const box = await page.evaluate(() => {
    const header = document.querySelector(".header")!.getBoundingClientRect();
    const frame = document.querySelector(".app-pane.active iframe")!.getBoundingClientRect();
    return { headerBottom: header.bottom, top: frame.top, bottom: frame.bottom, height: innerHeight };
  });
  expect(box.top).toBe(box.headerBottom);
  expect(box.bottom).toBe(box.height);
});

test("the shell is exactly the viewport", async ({ page }) => {
  await page.goto("/");
  await installByDrop(page);
  const sizes = await page.evaluate(() => ({
    shell: document.querySelector(".shell")!.getBoundingClientRect().height,
    viewport: window.visualViewport?.height ?? innerHeight,
  }));
  expect(sizes.shell).toBe(sizes.viewport);
});

// Installed on an iPhone (standalone): the page draws under the status bar
// and the home indicator. WebKit here has no insets, so the test sets the
// --safe-* variables styles.css reads env(safe-area-inset-*) into.
const NOTCH = { top: 59, bottom: 34 };

async function standalone(page: Page) {
  await page.addStyleTag({
    content: `:root { --safe-top: ${NOTCH.top}px !important; --safe-bottom: ${NOTCH.bottom}px !important; }`,
  });
}

/** What covers the top edge, and how the header and its tabs are painted. */
function headerPaint(page: Page) {
  return page.evaluate(() => {
    const header = document.querySelector(".header")!;
    const blur = (el: Element | null) => {
      const out: string[] = [];
      for (; el; el = el.parentElement) {
        const s = getComputedStyle(el);
        const mask = s.getPropertyValue("mask-image") || s.getPropertyValue("-webkit-mask-image");
        if (mask && mask !== "none") out.push(`${el.className} mask`);
        if (s.filter !== "none") out.push(`${el.className} filter`);
        const backdrop = s.getPropertyValue("backdrop-filter") || s.getPropertyValue("-webkit-backdrop-filter");
        if (backdrop && backdrop !== "none") out.push(`${el.className} backdrop`);
        if (s.opacity !== "1") out.push(`${el.className} opacity`);
      }
      return out;
    };
    const rect = header.getBoundingClientRect();
    return {
      top: rect.top,
      height: rect.height,
      paddingTop: getComputedStyle(header).paddingTop,
      background: getComputedStyle(header).backgroundColor,
      body: getComputedStyle(document.body).backgroundColor,
      // Everything at the top edge, under the status bar, is the header.
      edge: [8, innerWidth / 2, innerWidth - 8].every((x) => header.contains(document.elementFromPoint(x, 4))),
      effects: [...header.querySelectorAll(".nav a, .app-tab")].flatMap((el) => blur(el)),
    };
  });
}

for (const colorScheme of ["light", "dark"] as const) {
  test(`standalone, ${colorScheme}: a solid header under the status bar, the app to the bottom edge`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme });
    // Launched from the Home Screen: iOS sets navigator.standalone.
    await page.addInitScript(() => Object.defineProperty(navigator, "standalone", { value: true }));
    await page.goto("/");
    await expect(page.locator(".home")).toBeVisible();
    await standalone(page);
    // No Add to Home Screen hint once installed.
    await expect(page.getByRole("region", { name: "Install appOS" })).toBeHidden();
    await dropFile(page, "tall.wbn", tallBundle());
    await expect(homeIcon(page, "Tall")).toBeVisible();
    await expect(page.getByRole("status")).toBeHidden({ timeout: 5000 });

    const home = await headerPaint(page);
    expect(home).toMatchObject({ top: 0, height: 48 + NOTCH.top, paddingTop: `${NOTCH.top}px`, edge: true, effects: [] });
    // Opaque, the page's own colour.
    expect(home.background).toBe(home.body);
    expect(home.background).toBe(colorScheme === "dark" ? "rgb(10, 10, 10)" : "rgb(255, 255, 255)");
    await shot(page, `standalone-home-${colorScheme}`);

    await openApp(page, "Tall");
    await expect(appFrame(page).getByText("Row 1", { exact: true })).toBeVisible();
    expect(await headerPaint(page)).toMatchObject({ top: 0, edge: true, effects: [] });
    // The frame runs from the header to the bottom edge, home indicator
    // included, so the app's background fills it.
    const frame = await page.evaluate(() => {
      const r = document.querySelector(".app-pane.active iframe")!.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, height: innerHeight };
    });
    expect(frame).toEqual({ top: 48 + NOTCH.top, bottom: frame.height, height: frame.height });
    await shot(page, `standalone-app-${colorScheme}`);
  });
}
