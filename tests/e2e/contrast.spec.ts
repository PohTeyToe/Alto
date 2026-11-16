import { expect, test, type FrameLocator } from "@playwright/test";
import { resolve } from "node:path";

const bundle = resolve(import.meta.dirname, "../../examples/todo.wbn");

type RGB = [number, number, number];

function parse(color: string): RGB {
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
  return frame.locator(selector).first().evaluate((el) => {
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
    await page.getByTestId("file-input").setInputFiles(bundle);
    const frame = page.frameLocator("iframe.app-frame");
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
