// node --test scripts/embed-file.test.mjs (Playwright's WebKit: `pnpm exec playwright install webkit` once)
// appos.embedFile(slot, address) in the stub's shell (app-stub.mjs /__appos/shell), which shows files with appOS's own
// embeds.ts: Markdown's page shows a Slides deck by its address, in Slides, live as the deck changes, as the viewer it
// is shared with sees it (no Edit); an address the person can't open shows "Can't open this file" in its slot, and
// Markdown hears nothing of either. SHOTS=<dir> keeps screenshots of both.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { join } from "node:path";
import { webkit } from "playwright";
import { startStub } from "./app-stub.mjs";

const DECK = "https://appos.example/simon/q3.deck";
const PRIVATE = "https://appos.example/ed/private.deck";

let browser;
let slides;
let markdown;
before(async () => {
  browser = await webkit.launch();
  slides = await startStub("slides");
  // The deck, shared with the person as a viewer: what appOS's cloud would find at its address for them.
  markdown = await startStub("markdown", { files: { [DECK]: `${slides.url}/?role=viewer` } });
});
after(async () => {
  await browser?.close();
  await markdown?.close();
  await slides?.close();
});

/** Types `text` as the deck's owner, in Slides' own page. */
async function writeDeck(owner, text) {
  const box = owner.getByLabel("Deck");
  if (!(await box.isVisible())) await owner.getByRole("button", { name: "Edit" }).click();
  await box.fill(text);
}

test("a deck shown by its address renders in Slides inside Markdown, stays live, and a file the person can't open is refused in its slot", async () => {
  const context = await browser.newContext({ viewport: { width: 1000, height: 900 } });
  try {
    const owner = await context.newPage();
    await owner.goto(slides.url);
    await writeDeck(owner, "# Q3 plan\n\nShip embedFile");

    const page = await context.newPage();
    await page.goto(`${markdown.url}/__appos/shell`);
    const app = page.frameLocator("iframe.app");
    await app.locator("body").waitFor();
    const md = page.frames().find((f) => f.url().startsWith(markdown.url) && !f.url().includes("/__appos/shell"));
    // Markdown's page keeps two slots and names a file for each: only an address goes from it.
    await md.waitForFunction(() => window.apposStub?.appos);
    await md.evaluate(
      ([deck, other]) => {
        const slot = (top, height) => {
          const el = document.createElement("div");
          el.className = "slot";
          Object.assign(el.style, { position: "fixed", left: "24px", right: "24px", top: `${top}px`, height: `${height}px`, outline: "1px dotted #999", zIndex: "50" });
          document.body.append(el);
          return el;
        };
        window.apposStub.appos.embedFile(slot(80, 440), deck);
        window.apposStub.appos.embedFile(slot(560, 90), other);
      },
      [DECK, PRIVATE],
    );

    const shown = page.frameLocator(".app-embed iframe");
    await shown.getByText("Q3 plan").first().waitFor({ timeout: 20_000 });
    // The viewer's own access: Slides shows no Edit to them.
    assert.equal(await shown.getByRole("button", { name: "Edit" }).count(), 0);
    // Refused in its own slot, with why; Markdown's page sees no error. Both slots keep the size Markdown gave them:
    // a height coming back would tell it whether each file opened.
    const refused = page.locator(".app-embed-refused");
    await refused.waitFor();
    assert.match(await refused.innerText(), /Can't open this file\s+Nothing is at this address, or it isn't shared with you\./);
    assert.deepEqual(await md.evaluate(() => [...document.querySelectorAll(".slot")].map((s) => s.getBoundingClientRect().height)), [440, 90]);
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, "embed-file-1.png") });

    // Live: the owner changes the deck, and the shown one follows.
    await writeDeck(owner, "# Q4 plan\n\nShip embedFile, live");
    await shown.getByText("Q4 plan").first().waitFor({ timeout: 20_000 });
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, "embed-file-2.png") });

    assert.deepEqual(await md.evaluate(() => window.apposStub.embeds), [{ address: DECK }, { address: PRIVATE }]);
  } finally {
    await context.close();
  }
});
