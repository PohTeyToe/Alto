import { expect, test, type FrameLocator, type Locator } from "@playwright/test";
import { installByDrop, openApp, appFrame, homeIcon, clickApp } from "./helpers";

type RGB = [number, number, number];

function parse(color: string): RGB {
  // color(srgb r g b) (from color-mix) uses 0–1; rgb() uses 0–255.
  const srgb = /^color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)/.exec(color);
  if (srgb) return [Number(srgb[1]) * 255, Number(srgb[2]) * 255, Number(srgb[3]) * 255];
  const m = color.match(/[\d.]+/g);
  if (!m) throw new Error(`unparsed color ${color}`);
  return [Number(m[0]), Number(m[1]), Number(m[2])];
}

function luminance([r, g, b]: RGB) {
  const c = [r, g, b].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

function contrast(a: RGB, b: RGB) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Text colour and the first non-transparent background behind the element. */
async function colors(frame: FrameLocator, selector: string) {
  return colorsOf(frame.locator(selector).first());
}

async function colorsOf(locator: Locator) {
  return locator.evaluate((el) => {
    const color = getComputedStyle(el).color;
    let node: Element | null = el;
    while (node) {
      const bg = getComputedStyle(node).backgroundColor;
      if (bg !== "transparent" && !/rgba\(.*,\s*0\)$/.test(bg)) {
        return { color, background: bg };
      }
      node = node.parentElement;
    }
    return { color, background: "rgb(255, 255, 255)" };
  });
}

for (const colorScheme of ["light", "dark"] as const) {
  test(`todo text is readable in ${colorScheme} mode`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await page.goto("/");
    await installByDrop(page);
    await openApp(page);
    const frame = appFrame(page);
    await expect(frame.getByRole("button", { name: "Add" })).toBeVisible();

    for (const selector of ["button", "nav a.active", "nav a:not(.active)", "input[aria-label='New todo']", "li span"]) {
      const { color, background } = await colors(frame, selector);
      const ratio = contrast(parse(color), parse(background));
      expect(ratio, `${selector}: ${color} on ${background}`).toBeGreaterThan(3);
    }

    // The active nav link must look different from the inactive one.
    const active = await colors(frame, "nav a.active");
    const inactive = await colors(frame, "nav a:not(.active)");
    expect(active).not.toEqual(inactive);

    // The page background follows the scheme.
    const body = await colors(frame, "body");
    const dark = luminance(parse(body.background)) < 0.2;
    expect(dark).toBe(colorScheme === "dark");
  });
}

for (const colorScheme of ["light", "dark"] as const) {
  test(`the menu's Remove item stays readable on hover and focus in ${colorScheme} mode`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await page.goto("/");
    await installByDrop(page);
    await clickApp(page, "Todo", { button: "right" });
    const remove = page.getByRole("menuitem", { name: "Remove" });
    await expect(remove).toBeVisible();

    const check = async (state: string) => {
      const { color, background } = await colorsOf(remove);
      const ratio = contrast(parse(color), parse(background));
      expect(ratio, `Remove (${state}): ${color} on ${background}`).toBeGreaterThan(4.5);
    };
    await check("rest");
    await remove.hover();
    await check("hover");
    // Keyboard focus (focus-visible), with the pointer elsewhere.
    await page.mouse.move(0, 0);
    for (let i = 0; i < 8 && !(await remove.evaluate((el) => el === document.activeElement)); i++) {
      await page.keyboard.press("Tab");
    }
    await expect(remove).toBeFocused();
    expect(await remove.evaluate((el) => el.matches(":focus-visible"))).toBe(true);
    await check("focus");
  });
}
