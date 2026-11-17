import { expect, test, type Page } from "@playwright/test";
import { join } from "node:path";
import { dropFile, iconlessBundle, installByDrop, homeIcon } from "./helpers";
import { mockBridge } from "./desktop-mock";

// Mid-drag screenshots go to SCREENSHOT_DIR (default test-results/screens).
const dir = process.env.SCREENSHOT_DIR ?? "test-results/screens";

/** Installs Todo plus iconless apps, in that order. */
async function installApps(page: Page, names = ["Notes", "Weather", "Mail"]) {
  await page.goto("/");
  await installByDrop(page);
  for (const name of names) {
    await dropFile(page, `${name.toLowerCase()}.wbn`, iconlessBundle(name));
    await expect(icon(page, name)).toBeVisible();
  }
  await expect(page.getByRole("status")).toHaveCount(0, { timeout: 8000 });
}

const icon = (page: Page, name: string) => homeIcon(page, name);
const labels = (page: Page) => page.locator(".app-grid > li:not([data-builtin]) .app-label").allTextContents();

async function center(page: Page, name: string) {
  const box = (await icon(page, name).boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Waits for a drop to settle and the new order to render. */
async function settled(page: Page) {
  await expect(page.locator(".app-grid.reordering")).toHaveCount(0);
}

test.describe("desktop", () => {
  test.use({ viewport: { width: 1100, height: 640 } });

  test("drag with the mouse reorders, and the order survives reload", async ({ page }) => {
    await installApps(page);
    expect(await labels(page)).toEqual(["Todo", "Notes", "Weather", "Mail"]);

    const from = await center(page, "Mail");
    const to = await center(page, "Todo");
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x + 20, to.y, { steps: 12 });

    // Mid-drag: the icon is lifted, the others have slid along, and the
    // install overlay is nowhere.
    await expect(page.locator(".app-grid.reordering")).toHaveCount(1);
    await expect(page.locator("li.is-dragging")).toHaveAttribute("data-id", /.+/);
    await expect(page.locator(".drop-overlay")).toHaveCount(0);
    await page.waitForTimeout(250); // let the slide finish for the screenshot
    const todoShift = await page
      .locator("li", { has: page.getByRole("link", { name: "Todo", exact: true }) })
      .evaluate((li) => li.style.transform);
    expect(todoShift).toMatch(/^translate\(\d/);
    await page.screenshot({ path: join(dir, "reorder-desktop-mid-drag.png") });

    await page.mouse.up();
    await settled(page);
    expect(await labels(page)).toEqual(["Mail", "Todo", "Notes", "Weather"]);
    // Dropping does not open the app.
    await expect(page).toHaveURL(/\/$/);

    await page.reload();
    await expect(icon(page, "Mail")).toBeVisible();
    expect(await labels(page)).toEqual(["Mail", "Todo", "Notes", "Weather"]);

    // New installs go at the end.
    await dropFile(page, "photos.wbn", iconlessBundle("Photos"));
    await expect(icon(page, "Photos")).toBeVisible();
    expect(await labels(page)).toEqual(["Mail", "Todo", "Notes", "Weather", "Photos"]);
  });

  test("appOS Desktop: Browser and Terminal move like any app", async ({ page }) => {
    await mockBridge(page);
    await installApps(page, ["Notes"]);
    // Everything but the pinned App Store, in order.
    const all = () => page.locator('.app-grid > li:not([data-builtin="store"]) .app-label').allTextContents();
    expect(await all()).toEqual(["Todo", "Notes", "Browser", "Terminal"]);
    const builtin = (name: string) => page.locator(".home").getByRole("button", { name, exact: true });
    const at = async (l: ReturnType<typeof builtin>) => {
      const b = (await l.boundingBox())!;
      return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    };

    // Terminal to the front, Browser between the apps.
    for (const [name, target] of [["Terminal", "Todo"], ["Browser", "Notes"]] as const) {
      const from = await at(builtin(name));
      const to = await center(page, target);
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(to.x - 20, to.y, { steps: 12 });
      await page.mouse.up();
      await settled(page);
    }
    expect(await all()).toEqual(["Terminal", "Todo", "Browser", "Notes"]);
    // Dropping does not open it.
    await expect(page).toHaveURL(/\/$/);
    await page.reload();
    await expect(builtin("Terminal")).toBeVisible();
    expect(await all()).toEqual(["Terminal", "Todo", "Browser", "Notes"]);
    // A click still opens it.
    await builtin("Terminal").click();
    await expect(page).toHaveURL(/\/apps\/terminal-[0-9a-f]+$/);
  });

  test("a click without dragging still opens the app", async ({ page }) => {
    await installApps(page, ["Notes"]);
    await icon(page, "Notes").click();
    await expect(page).toHaveURL(/\/apps\/[\w-]+$/);
  });

  test("dropping a file still shows the install overlay", async ({ page }) => {
    await installApps(page, []);
    await page.evaluate(() => {
      const dt = new DataTransfer();
      dt.items.add(new File(["x"], "x.wbn"));
      window.dispatchEvent(new DragEvent("dragenter", { bubbles: true, dataTransfer: dt }));
    });
    await expect(page.locator(".drop-overlay")).toBeVisible();
  });

  test("Move in the menu reorders with the keyboard", async ({ page }) => {
    await installApps(page);
    await icon(page, "Todo").click({ button: "right" });
    await expect(page.getByRole("menu").getByRole("menuitem")).toHaveText([
      "New",
      "Files",
      "App info",
      "Download",
      "Move",
      "Move to folder",
      "Remove",
    ]);
    await page.getByRole("menuitem", { name: "Move", exact: true }).click();
    await expect(icon(page, "Todo")).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await expect(icon(page, "Todo")).toBeFocused();
    await page.keyboard.press("Enter");
    expect(await labels(page)).toEqual(["Notes", "Weather", "Todo", "Mail"]);
    await expect(page).toHaveURL(/\/$/);

    // Escape puts it back.
    await icon(page, "Mail").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Move", exact: true }).click();
    await page.keyboard.press("ArrowLeft");
    expect(await labels(page)).toEqual(["Notes", "Weather", "Mail", "Todo"]);
    await page.keyboard.press("Escape");
    expect(await labels(page)).toEqual(["Notes", "Weather", "Todo", "Mail"]);

    await page.reload();
    await expect(icon(page, "Todo")).toBeVisible();
    expect(await labels(page)).toEqual(["Notes", "Weather", "Todo", "Mail"]);
  });
});

/** Each reorderable cell's centre and size, before any drag. */
async function slots(page: Page) {
  return page.locator(".app-grid > li[data-id]").evaluateAll((lis) =>
    lis.map((li) => {
      const r = li.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height };
    }),
  );
}

/**
 * The order the grid shows mid-drag: every resting icon sits in the slot
 * nearest to it (transforms included), the dragged one takes the free slot.
 */
async function shownOrder(page: Page, base: { x: number; y: number }[]) {
  return page.locator(".app-grid > li[data-id]").evaluateAll((lis, base) => {
    const out: (string | null)[] = base.map(() => null);
    let dragged = "";
    for (const li of lis) {
      const label = li.querySelector(".app-label")?.textContent ?? "";
      if (li.classList.contains("is-dragging")) {
        dragged = label;
        continue;
      }
      const r = li.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      let best = 0;
      base.forEach((s, i) => {
        if (Math.hypot(s.x - cx, s.y - cy) < Math.hypot(base[best].x - cx, base[best].y - cy)) best = i;
      });
      out[best] = label;
    }
    out[out.indexOf(null)] = dragged;
    return out;
  }, base);
}

/**
 * Drags `name` to slot `to` the way a hand does: straight through every icon
 * on the way and over the target's middle, then rests just off its middle.
 * Returns the order shown mid-drag and the order after the drop.
 */
async function dragToSlot(page: Page, name: string, to: number) {
  const base = await slots(page);
  const from = base[(await labels(page)).indexOf(name)];
  const target = base[to];
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(target.x, target.y, { steps: 16 });
  await page.mouse.move(target.x, target.y + target.h * 0.3, { steps: 4 });
  await page.waitForTimeout(450); // the others slide, and finish sliding
  const live = await shownOrder(page, base);
  await page.mouse.up();
  await settled(page);
  await expect(page.locator(".folder-icon")).toHaveCount(0);
  return { live, after: await labels(page) };
}

test.describe("grid", () => {
  // A phone's four columns, so six apps wrap onto a second row.
  test.use({ viewport: { width: 390, height: 800 } });

  const six = ["Todo", "Notes", "Weather", "Mail", "Maps", "Music"];

  test("forward and backward by one and two: the drop lands where the preview showed", async ({ page }) => {
    await installApps(page, six.slice(1));
    const base = await slots(page);
    expect(base[3].y).toBe(base[0].y);
    expect(base[4].y).toBeGreaterThan(base[0].y);

    // Forward by one.
    let r = await dragToSlot(page, "Todo", 1);
    expect(r.after).toEqual(["Notes", "Todo", "Weather", "Mail", "Maps", "Music"]);
    expect(r.live).toEqual(r.after);
    // Backward by one.
    r = await dragToSlot(page, "Todo", 0);
    expect(r.after).toEqual(six);
    expect(r.live).toEqual(r.after);
    // Forward by two.
    r = await dragToSlot(page, "Todo", 2);
    expect(r.after).toEqual(["Notes", "Weather", "Todo", "Mail", "Maps", "Music"]);
    expect(r.live).toEqual(r.after);
    // Backward by two.
    r = await dragToSlot(page, "Todo", 0);
    expect(r.after).toEqual(six);
    expect(r.live).toEqual(r.after);

    await page.reload();
    await expect(icon(page, "Music")).toBeVisible();
    expect(await labels(page)).toEqual(six);
  });

  test("across a row wrap, both ways, and onto the last slot", async ({ page }) => {
    await installApps(page, six.slice(1));

    // Row 1 to row 2.
    let r = await dragToSlot(page, "Notes", 4);
    expect(r.after).toEqual(["Todo", "Weather", "Mail", "Maps", "Notes", "Music"]);
    expect(r.live).toEqual(r.after);
    // Row 2 back to row 1.
    r = await dragToSlot(page, "Maps", 1);
    expect(r.after).toEqual(["Todo", "Maps", "Weather", "Mail", "Notes", "Music"]);
    expect(r.live).toEqual(r.after);
    // The last slot.
    r = await dragToSlot(page, "Todo", 5);
    expect(r.after).toEqual(["Maps", "Weather", "Mail", "Notes", "Music", "Todo"]);
    expect(r.live).toEqual(r.after);
    // And from the last slot to the first.
    r = await dragToSlot(page, "Todo", 0);
    expect(r.after).toEqual(["Todo", "Maps", "Weather", "Mail", "Notes", "Music"]);
    expect(r.live).toEqual(r.after);
  });

  test("resting on an icon's middle still makes a folder", async ({ page }) => {
    await installApps(page, ["Notes", "Weather"]);
    const base = await slots(page);
    await page.mouse.move(base[2].x, base[2].y);
    await page.mouse.down();
    // Through Notes on the way, then rest on Todo.
    await page.mouse.move(base[0].x, base[0].y, { steps: 16 });
    await expect(page.locator("li.is-drop-target")).toHaveCount(1, { timeout: 2000 });
    await page.mouse.up();
    await expect(page.locator(".folder-icon")).toHaveCount(1);
    expect(await labels(page)).toEqual(["Folder", "Notes"]);
  });
});

test.describe("touch", () => {
  test.use({ viewport: { width: 390, height: 760 }, hasTouch: true, isMobile: true });

  /** Raw touch input through CDP, so the browser runs its real gesture logic. */
  async function touch(page: Page) {
    const cdp = await page.context().newCDPSession(page);
    const send = (
      type: "touchStart" | "touchMove" | "touchEnd",
      points: { x: number; y: number }[],
    ) =>
      cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points });
    return {
      start: (p: { x: number; y: number }) => send("touchStart", [p]),
      async moveTo(from: { x: number; y: number }, to: { x: number; y: number }, steps = 12) {
        for (let i = 1; i <= steps; i++) {
          await send("touchMove", [
            { x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps },
          ]);
        }
      },
      end: () => send("touchEnd", []),
    };
  }

  test("press, hold and drag reorders, and the order survives reload", async ({ page }) => {
    await installApps(page);
    const t = await touch(page);
    const from = await center(page, "Todo");
    const to = await center(page, "Weather");

    await t.start(from);
    await page.waitForTimeout(550);
    // Held still: the icon is up and its menu is showing.
    await expect(page.locator("li.is-lifted")).toHaveCount(1);
    await expect(page.getByRole("menu")).toBeVisible();

    await t.moveTo(from, { x: to.x + 10, y: to.y });
    await expect(page.getByRole("menu")).toHaveCount(0);
    await expect(page.locator(".app-grid.reordering")).toHaveCount(1);
    await expect(page.locator(".drop-overlay")).toHaveCount(0);
    await page.waitForTimeout(250);
    await page.screenshot({ path: join(dir, "reorder-phone-mid-drag.png") });
    // The page did not scroll under the finger.
    expect(await page.evaluate(() => scrollY)).toBe(0);

    await t.end();
    await settled(page);
    expect(await labels(page)).toEqual(["Notes", "Weather", "Todo", "Mail"]);
    await expect(page).toHaveURL(/\/$/);

    await page.reload();
    await expect(icon(page, "Todo")).toBeVisible();
    expect(await labels(page)).toEqual(["Notes", "Weather", "Todo", "Mail"]);
  });

  test("a long press without moving opens the menu", async ({ page }) => {
    await installApps(page, ["Notes"]);
    const t = await touch(page);
    const at = await center(page, "Notes");
    await t.start(at);
    await page.waitForTimeout(600);
    await t.end();
    await expect(page.getByRole("menu").getByRole("menuitem")).toHaveText([
      "New",
      "Files",
      "App info",
      "Download",
      "Move",
      "Move to folder",
      "Remove",
    ]);
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator("li.is-lifted")).toHaveCount(0);
    expect(await labels(page)).toEqual(["Todo", "Notes"]);
  });

  test("a quick drag before the hold does not reorder", async ({ page }) => {
    await installApps(page);
    const t = await touch(page);
    const from = await center(page, "Todo");
    const to = await center(page, "Weather");
    await t.start(from);
    await t.moveTo(from, to, 6);
    await t.end();
    await expect(page.locator(".app-grid.reordering")).toHaveCount(0);
    expect(await labels(page)).toEqual(["Todo", "Notes", "Weather", "Mail"]);
  });

  test("a tap opens the app", async ({ page }) => {
    await installApps(page, ["Notes"]);
    const at = await center(page, "Notes");
    await page.touchscreen.tap(at.x, at.y);
    await expect(page).toHaveURL(/\/apps\/[\w-]+$/);
  });
});
