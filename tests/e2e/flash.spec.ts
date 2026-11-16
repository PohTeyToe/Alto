import { expect, test, type Page } from "@playwright/test";
import { inflateSync } from "node:zlib";
import { SANDBOX_PORT, installByDrop } from "./helpers";
const WHITE = "rgb(255, 255, 255)";

/** RGB of a 1x1 PNG. With a single pixel every PNG filter is a no-op. */
function pixel(png: Buffer): [number, number, number] {
  let offset = 8;
  let colorType = 0;
  const idat: Buffer[] = [];
  while (offset < png.length) {
    const length = png.readUInt32BE(offset);
    const type = png.toString("ascii", offset + 4, offset + 8);
    const data = png.subarray(offset + 8, offset + 8 + length);
    if (type === "IHDR") colorType = data[9];
    if (type === "IDAT") idat.push(data);
    offset += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(idat));
  if (colorType !== 2 && colorType !== 6) throw new Error(`color type ${colorType}`);
  return [raw[1], raw[2], raw[3]];
}

/** Samples the app area on screen and every sandbox document's background. */
async function sample(page: Page) {
  const stage = await page.locator(".app-stage").boundingBox();
  const shots: [number, number, number][] = [];
  if (stage) {
    const png = await page.screenshot({
      clip: { x: Math.floor(stage.x + stage.width / 2), y: Math.floor(stage.y + 40), width: 1, height: 1 },
    });
    shots.push(pixel(png));
  }
  const styles: { url: string; background: string }[] = [];
  for (const frame of page.frames()) {
    if (!frame.url().includes(`:${SANDBOX_PORT}`)) continue;
    const background = await frame
      .evaluate(() => {
        // The canvas takes the root's background, or the body's if the root has none.
        const root = getComputedStyle(document.documentElement).backgroundColor;
        return root === "rgba(0, 0, 0, 0)" && document.body
          ? getComputedStyle(document.body).backgroundColor
          : root;
      })
      .catch(() => null);
    if (background) styles.push({ url: frame.url(), background });
  }
  return { shots, styles };
}

test("opening an app in dark mode never paints white", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  // Slow the boot script down so the boot phase is long enough to sample.
  await page.route(new RegExp(`:${SANDBOX_PORT}/__appos/assets/boot-.*\\.js$`), async (route) => {
    await new Promise((r) => setTimeout(r, 600));
    await route.continue();
  });

  await page.goto("/");
  await installByDrop(page);
  await page.getByRole("link", { name: "Todo", exact: true }).click();
  await expect(page.locator(".app-stage")).toBeVisible();

  const frame = page.frameLocator("iframe.app-frame");
  const seen = { shots: 0, bootStyles: 0, appStyles: 0 };
  const deadline = Date.now() + 15_000;
  let appVisible = false;
  while (Date.now() < deadline) {
    const { shots, styles } = await sample(page);
    for (const rgb of shots) {
      seen.shots++;
      expect(rgb, "screen pixel in the app area").not.toEqual([255, 255, 255]);
    }
    for (const { url, background } of styles) {
      if (url.includes("/__appos/boot.html")) seen.bootStyles++;
      else seen.appStyles++;
      expect(background, `background of ${url}`).not.toBe(WHITE);
    }
    if (appVisible) break;
    appVisible = await frame
      .getByRole("button", { name: "Add" })
      .isVisible()
      .catch(() => false);
  }

  expect(appVisible).toBe(true);
  expect(seen.bootStyles, "sampled the boot page").toBeGreaterThan(0);
  expect(seen.appStyles, "sampled the app").toBeGreaterThan(0);
  expect(seen.shots).toBeGreaterThan(1);
  await expect(page.locator("iframe.app-frame")).toHaveCSS("visibility", "visible");
});

test("the boot page is dark on its own in dark mode", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto(`http://localhost:${SANDBOX_PORT}/__appos/boot.html`);
  const bg = await page.evaluate(
    () => getComputedStyle(document.documentElement).backgroundColor,
  );
  expect(bg).toBe("rgb(10, 10, 10)");
});
