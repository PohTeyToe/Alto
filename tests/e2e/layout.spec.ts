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
