// Apps inside apps (sandbox/src/frame-policy.ts, frame-policy.md). The top page is the dev dashboard's origin, an
// appOS shell, with <AppOSApp> on it (tests/e2e/embed/): it opens app A as appOS does, on A's own origin, and serves
// AI with a fake service. A's page hosts B with <AppOSApp> (nested/host.ts): B runs on an origin of its own for
// that chain of pages, with its own storage, and A's own answers never reach B's asks.
import { expect, test, type Page } from "@playwright/test";
import { labelIn } from "../../src/lib/swbn/identity";
import { SANDBOX_PORT } from "./helpers";
import { hostApp, leafApp, type App } from "./nested/apps";

const SANDBOX = `http://{key}.localhost:${SANDBOX_PORT}`;
const at = (label: string) => SANDBOX.replace("{key}", label);

/** The tests that need location.ancestorOrigins, which Firefox lacks: it gets no embeds. */
const needsAncestors = (browserName: string) => test.skip(browserName === "firefox", "Firefox shows no ancestors, so it runs no embeds.");

let served = 0;
/** Opens `app` right under the shell, as appOS opens an app. */
async function open(page: Page, app: App) {
  const name = `/__test/nested-${++served}.swbn`;
  await page.route(`**${name}`, (route) => route.fulfill({ body: Buffer.from(app.bytes), contentType: "application/octet-stream" }));
  await page.goto(`/tests/e2e/embed/index.html?${new URLSearchParams({ src: name, sandbox: SANDBOX })}`);
  return page.frameLocator("iframe");
}

/** The document of the app page on `origin`, wherever it is in the tree: what it holds (window.stop() ends its load). */
async function pageAt(page: Page, origin: string) {
  await expect.poll(() => page.frames().some((f) => f.url().startsWith(`${origin}/`) && !f.url().includes("/__appos/"))).toBe(true);
  const frame = page.frames().find((f) => f.url().startsWith(`${origin}/`))!;
  return () => frame.evaluate(() => document.documentElement.innerHTML).catch(() => "(not yet)");
}

test("an app hosts an app that hosts an app: each on its chain's own origin, and their AI asks go to the top", async ({ page, baseURL, browserName }) => {
  needsAncestors(browserName);
  const top = new URL(baseURL!).origin;
  const C = await leafApp();
  const B = await hostApp(SANDBOX, { inner: C });
  const A = await hostApp(SANDBOX, { inner: B });
  const a = await open(page, A);
  const b = a.frameLocator("iframe");
  const c = b.frameLocator("iframe");
  const OA = at(await labelIn(A.did));
  const OB = at(await labelIn(B.did, [OA, top]));
  const OC = at(await labelIn(C.did, [OB, OA, top]));
  await expect(a.locator("#origin")).toHaveText(OA);
  await expect(b.locator("#origin")).toHaveText(OB);
  await expect(c.locator("#origin")).toHaveText(OC);
  await expect(c.locator("#runs")).toHaveText("0");
  // C's ask goes up through B and A, each of which denies AI itself, to the top, which answers.
  await c.getByRole("button", { name: "Ask" }).click();
  await expect(c.locator("#out")).toHaveText("fake reply to ping");
  expect(await page.evaluate(() => (window as unknown as { aiCalls: unknown[] }).aiCalls)).toEqual([{ model: "probe-model", text: "ping" }]);
});

test("A's copy of B starts empty and stays apart: from the person's own B, and from A", async ({ page, browserName }) => {
  needsAncestors(browserName);
  const B = await leafApp();
  const A = await hostApp(SANDBOX, { inner: B });
  // The person's own B, opened twice.
  await expect((await open(page, B)).locator("#runs")).toHaveText("0");
  await expect((await open(page, B)).locator("#runs")).toHaveText("1");
  // A's copy of B: a new origin, nothing of the person's B in it.
  const a = await open(page, A);
  const b = a.frameLocator("iframe");
  await expect(b.locator("#runs")).toHaveText("0");
  await expect(b.locator("#origin")).not.toHaveText(at(await labelIn(B.did)));
  await expect(a.locator("#runs")).toHaveText("0");
  // Each counts its own runs: neither reads or writes the other's storage.
  const again = await open(page, A);
  await expect(again.locator("#runs")).toHaveText("1");
  await expect(again.frameLocator("iframe").locator("#runs")).toHaveText("1");
  // And the person's own B never ran in A.
  await expect((await open(page, B)).locator("#runs")).toHaveText("2");
});

test("inside A, B can't open on its own origin: neither booted nor its page loaded directly", async ({ page, browserName }) => {
  needsAncestors(browserName);
  const B = await leafApp();
  const own = at(await labelIn(B.did));
  await expect((await open(page, B)).locator("#runs")).toHaveText("0");

  // A sends B's bundle to B's own origin.
  const booting = await open(page, await hostApp(SANDBOX, { raw: { origin: own, bundle: B } }));
  await expect(booting.locator("#err")).toContainText("doesn't run on this origin inside");

  // A frames B's page on B's own origin, where the person's B is installed: it stops before B's scripts run.
  const pageHost = await hostApp(SANDBOX, { raw: { origin: own, path: "/" } });
  await open(page, pageHost);
  // Emptied by the sandbox's agent, which runs first: B's own script never ran (the count below).
  await expect.poll(await pageAt(page, own)).toBe("");

  await expect((await open(page, B)).locator("#runs")).toHaveText("1");
});

test("B's origin inside A refuses to run inside C", async ({ page, baseURL, browserName }) => {
  needsAncestors(browserName);
  const top = new URL(baseURL!).origin;
  const B = await leafApp();
  const A = await hostApp(SANDBOX, { inner: B });
  await expect((await open(page, A)).frameLocator("iframe").locator("#runs")).toHaveText("0");
  const inA = at(await labelIn(B.did, [at(await labelIn(A.did)), top]));

  // C sends B's bundle to the origin of B inside A.
  const booting = await open(page, await hostApp(SANDBOX, { raw: { origin: inA, bundle: B } }));
  await expect(booting.locator("#err")).toContainText("doesn't run on this origin inside");

  // C frames that origin's page, where A's copy of B is installed: it stops.
  await open(page, await hostApp(SANDBOX, { raw: { origin: inA, path: "/" } }));
  await expect.poll(await pageAt(page, inA)).toBe("");

  // A's copy ran once, only in A.
  await expect((await open(page, A)).frameLocator("iframe").locator("#runs")).toHaveText("1");
});

test("where the browser shows no ancestors (Firefox), an app's page runs only in the frame appOS's boot put it in", async ({ page, browserName }) => {
  test.skip(browserName !== "firefox", "The other engines show ancestors, which the tests above check.");
  const B = await leafApp();
  const own = at(await labelIn(B.did));
  // The person's own B, right under the shell: its boot page names the frame it runs in.
  await expect((await open(page, B)).locator("#runs")).toHaveText("0");
  // An app frames B's page on B's own origin in a frame of its own: it stops before B's scripts run.
  const a = await open(page, await hostApp(SANDBOX, { raw: { origin: own, path: "/" } }));
  await expect(a.locator("#runs")).toHaveText("0");
  await expect.poll(await pageAt(page, own)).toBe("");
  await expect((await open(page, B)).locator("#runs")).toHaveText("1");
});
