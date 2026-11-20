import { appFrame, homeIcon, clickApp } from "./helpers";
import type { Page } from "@playwright/test";

declare global {
  interface Window {
    __apposClickAt?: number;
    __apposAddAt?: number;
  }
}

/**
 * Times click-to-app-ready inside the browser, so Playwright's polling does
 * not add noise. The dashboard records when an app link is clicked; the app
 * frame records when its "Add" button first appears. Both use the shared
 * high-resolution epoch clock (timeOrigin + now).
 */
export async function installTimingProbes(page: Page) {
  await page.addInitScript(() => {
    const now = () => performance.timeOrigin + performance.now();
    // Framed means the sandbox, on whatever origin it runs.
    if (window.top !== window) {
      const check = () => {
        if (window.__apposAddAt) return true;
        const button = [...document.querySelectorAll("button")].find(
          (b) => b.textContent === "Add",
        );
        if (button) window.__apposAddAt = now();
        return Boolean(button);
      };
      const observer = new MutationObserver(() => {
        if (check()) observer.disconnect();
      });
      observer.observe(document, { childList: true, subtree: true });
    } else {
      addEventListener(
        "click",
        (e) => {
          if ((e.target as Element | null)?.closest?.("a, .app-icon, .file-row-open")) window.__apposClickAt = now();
        },
        true,
      );
    }
  });
}

/** Clicks the app link and returns ms from click to the app's first render. */
export async function timeOpen(page: Page, appName: string): Promise<number> {
  await clickApp(page, appName);
  const frame = appFrame(page);
  await frame.getByRole("button", { name: "Add" }).waitFor({ state: "visible" });
  const clickAt = await page.evaluate(() => window.__apposClickAt!);
  const app = page.frames().find((f) => f.parentFrame() === page.mainFrame())!;
  const addAt = await app.evaluate(() => window.__apposAddAt!);
  return Math.round(addAt - clickAt);
}

export function median(xs: number[]) {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}
