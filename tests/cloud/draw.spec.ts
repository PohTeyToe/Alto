// End to end with the Draw example (examples/draw): two people, three
// browser contexts, the mock accounts issuer, the real workers under
// wrangler dev. Draw is signed here with a test key under its real DID,
// did:web:simonfarshid.com:apps:draw, whose document is mocked for the
// sandbox (browser route) and the cloud (the test fetch server).
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { packFiles } from "../../src/lib/pack";
import { signBundle, type Signer } from "../../src/lib/swbn/integrity";
import { dropFile } from "../e2e/helpers";
import { DASHBOARD, didDocument, newSigner, sha512Hex } from "./apps";
import { mockRoute } from "./client";
import { innerBundle } from "../../src/lib/swbn/integrity";

const DID = "did:web:simonfarshid.com:apps:draw";
const ROOT = resolve(import.meta.dirname, "../..");
const DIST = join(ROOT, "examples/draw/dist");

test.describe.configure({ mode: "serial" });

let signer: Signer;
let swbn: Uint8Array;
let hash: string;

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : [join(dir, n)]));
}

test.beforeAll(async () => {
  execFileSync(process.execPath, [join(ROOT, "node_modules/vite/bin/vite.js"), "build", "--config", "examples/draw/vite.config.ts", "--logLevel", "warn"], {
    cwd: ROOT,
    stdio: "inherit",
  });
  signer = await newSigner();
  if (process.env.DEBUG_CLOUD) console.log("[debug] signer", (await import("../../src/lib/swbn/keys")).formatKey(signer.key));
  // A file unique to this run: the cloud stores bundles by the hash of the
  // inner .wbn, so the same build signed with another run's key would
  // resolve to that run's copy.
  const wbn = packFiles([
    ...walk(DIST).map((f) => ({ path: `/${relative(DIST, f)}`, body: readFileSync(f) })),
    { path: "/test-run.txt", body: crypto.randomUUID() },
  ]);
  swbn = await signBundle(wbn, DID, [signer]);
  hash = await sha512Hex(innerBundle(swbn));
  // The cloud resolves the DID through the test fetch server.
  await mockRoute("https://simonfarshid.com/apps/draw/did.json", didDocument(DID, [signer]), "application/did+json");
});

async function newContext(browser: Browser): Promise<BrowserContext> {
  const ctx = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] });
  if (process.env.DEBUG_CLOUD) {
    ctx.on("console", (m) => console.log(`[console ${m.type()}]`, m.text().slice(0, 400)));
    ctx.on("weberror", (e) => console.log("[pageerror]", e.error().message));
    ctx.on("response", (r) => /__appos\/cloud|\/api\//.test(r.url()) && console.log("[resp]", r.status(), r.url().slice(0, 150)));
  }
  // The sandbox (and the dashboard's publisher check) resolve the DID through /__appos/did.
  await ctx.route(
    (url) => url.pathname === "/__appos/did" && url.searchParams.get("id") === DID,
    (route) =>
      route.fulfill({
        json: didDocument(DID, [signer]),
        headers: { "cache-control": "no-store", "access-control-allow-origin": DASHBOARD },
      }),
  );
  return ctx;
}

/** Signs in on the mock accounts page as `who`. */
async function completeSignIn(page: Page, who: string) {
  await page.getByLabel("Sign in as").fill(who);
  await page.getByRole("button", { name: "Continue" }).click();
}

async function signIn(page: Page, who: string) {
  await page.goto("/");
  await page.getByRole("button", { name: "Sign in" }).click();
  await completeSignIn(page, who);
  await expect(page.getByRole("button", { name: /^Account/ })).toBeVisible();
}

const frame = (page: Page) => page.frameLocator(".app-pane.active iframe.app-frame");
const canvas = (page: Page) => frame(page).getByTestId("canvas");

async function stroke(page: Page, dx = 0) {
  const c = canvas(page);
  await expect(c).toBeVisible();
  const box = (await c.boundingBox())!;
  const x = box.x + 60 + dx;
  const y = box.y + 60;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(x + i * 12, y + i * 6);
  await page.mouse.up();
}

const strokes = (page: Page) => canvas(page).getAttribute("data-strokes").then(Number);

let alice: BrowserContext;
let bob: BrowserContext;
let a1: Page;
let link: string;

test("Alice signs in, installs Draw, draws; a second tab sees the same board", async ({ browser }) => {
  alice = await newContext(browser);
  a1 = await alice.newPage();
  await signIn(a1, "alice");
  await dropFile(a1, "draw.swbn", swbn);
  await a1.locator(".home").getByRole("link", { name: "Draw", exact: true }).click();
  await expect(frame(a1).getByTestId("status")).toHaveText("connected", { timeout: 20_000 });
  await stroke(a1);
  await expect.poll(() => strokes(a1)).toBe(1);

  const a2 = await alice.newPage();
  await a2.goto(a1.url());
  await expect.poll(() => strokes(a2), { timeout: 20_000 }).toBe(1);
  await stroke(a2, 100);
  await expect.poll(() => strokes(a1)).toBe(2);
  await a2.close();
});

test("Bob, signed out, opens a share link without installing, signs in, joins and sees live strokes", async ({ browser }) => {
  await frame(a1).getByRole("button", { name: "Share" }).click();
  await expect(frame(a1).getByRole("status")).toHaveText("Share link copied");
  link = await a1.evaluate(() => navigator.clipboard.readText());
  expect(link).toMatch(new RegExp(`^${DASHBOARD}/a/did%3Aweb%3Asimonfarshid\\.com%3Aapps%3Adraw/b-[a-z0-9]+\\?h=${hash}#k=[A-Za-z0-9_-]+$`));

  bob = await newContext(browser);
  const b = await bob.newPage();
  await b.goto(link);
  // First open of an unknown app: who published it and what it asks for.
  const sheet = b.getByRole("dialog", { name: "Open Draw" });
  await expect(sheet.getByTestId("share-publisher")).toHaveText("by simonfarshid.com ✓");
  await expect(sheet).toContainText("Uses the appOS cloud");
  await sheet.getByRole("button", { name: "Open" }).click();
  // Signed out: the app's own sheet asks to sign in.
  await frame(b).getByRole("button", { name: "Sign in with assistant-ui" }).click();
  await completeSignIn(b, "bob");
  // Back on the link (its #k restored), into the room.
  await expect.poll(() => strokes(b), { timeout: 30_000 }).toBe(2);
  await expect(b.locator(".app-tab.active .app-tab-install")).toBeVisible();
  // Not on the home screen.
  await b.getByRole("link", { name: "Dashboard", exact: true }).click();
  await expect(b.locator(".home").getByRole("link", { name: "Draw", exact: true })).toHaveCount(0);
  await b.goBack();

  // Live both ways.
  await stroke(b, 200);
  await expect.poll(() => strokes(a1)).toBe(3);
  await stroke(a1, 300);
  await expect.poll(() => strokes(b)).toBe(4);
  await expect(frame(b).getByTestId("me")).toHaveText("bob");

  // Install keeps the same app (origin and data) and puts it on the home screen.
  await b.locator(".app-tab.active .app-tab-install").click();
  await expect(b.locator(".app-tab.active .app-tab-install")).toHaveCount(0);
  await b.getByRole("link", { name: "Dashboard", exact: true }).click();
  await expect(b.locator(".home").getByRole("link", { name: "Draw", exact: true })).toBeVisible();
});

test("Bob's own new board is his alone", async () => {
  const b = bob.pages()[0];
  await b.locator(".home").getByRole("link", { name: "Draw", exact: true }).click();
  await frame(b).locator("summary[aria-label=More]").click();
  await frame(b).getByRole("button", { name: "New board" }).click();
  await expect.poll(() => strokes(b), { timeout: 20_000 }).toBe(0);
});

test("a wrong #k is refused; resetting the link ends the old one", async ({ browser }) => {
  const carol = await newContext(browser);
  const c = await carol.newPage();
  await signIn(c, "carol");
  await c.goto(link.replace(/#k=.*/, "#k=" + "A".repeat(32)));
  await c.getByRole("dialog", { name: "Open Draw" }).getByRole("button", { name: "Open" }).click();
  await expect(frame(c).getByRole("alert")).toHaveText(/no longer works/, { timeout: 20_000 });

  // Alice resets the link; the old one stops working for Dave.
  await frame(a1).locator("summary[aria-label=More]").click();
  await frame(a1).getByRole("button", { name: "Reset share link" }).click();
  await expect(frame(a1).getByRole("status")).toHaveText("Old share links no longer work");
  const dave = await newContext(browser);
  const d = await dave.newPage();
  await signIn(d, "dave");
  await d.goto(link);
  await d.getByRole("dialog", { name: "Open Draw" }).getByRole("button", { name: "Open" }).click();
  await expect(frame(d).getByRole("alert")).toHaveText(/no longer works/, { timeout: 20_000 });
  await carol.close();
  await dave.close();
});

test("a link with a bad or unknown build hash is refused", async ({ browser }) => {
  const eve = await newContext(browser);
  const e = await eve.newPage();
  await e.goto(link.replace(/\?h=[0-9a-f]+/, "?h=" + "0".repeat(128)));
  await expect(e.getByRole("alert")).toContainText("could not be found");
  await e.goto(link.replace(/\?h=[0-9a-f]+/, "?h=nothex"));
  await expect(e.getByRole("alert")).toContainText("malformed");
  await eve.close();
});

test.afterAll(async () => {
  await alice?.close();
  await bob?.close();
});
