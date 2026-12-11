// Mint's page in the shell, against the local cloud (cloud/mint.ts): a person makes their store, sees what their CLI
// deployed, promotes a build and rolls back from the page, and a deploy's link opens that build in appOS.
//
// The suites sign Mint with a key of their own (the cloud's test env lets any app make Mint's host call). Mint's apps'
// DIDs name production's host, so the sandbox's DID lookups for them are answered from the test dashboard's own
// /mint/ files.
import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { appFrame, clickApp, dropFile, signInToCloud } from "../e2e/helpers";
import { DASHBOARD } from "./apps";
import { auiToken, mockRoute } from "./client";
import { packFiles } from "../../src/lib/pack";

const repoRoot = resolve(import.meta.dirname, "../..");
const SHOTS = process.env.APPOS_SHOTS_DIR;
const uniq = () => Math.random().toString(36).slice(2, 8);
let dir: string;
let mintBundle: Buffer;

test.beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "mint-ui-"));
  const key = join(dir, "key.pem");
  const keygen = execFileSync(process.execPath, [join(repoRoot, "scripts/appos.mjs"), "keygen", key], { encoding: "utf8" });
  const did = /did:key:\S+/.exec(keygen)![0];
  const built = join(dir, "dist");
  const env = { ...process.env, INIT_CWD: repoRoot, APPOS_MINT_DID: did, APPOS_MINT_VERSION: "0.0.1", APPOS_MINT_BUILD: "1", APPOS_MINT_OUT: built };
  execFileSync(process.execPath, [join(repoRoot, "node_modules/vite/bin/vite.js"), "build", "--bypass-lock", "-c", "apps/mint/vite.config.ts", "--logLevel", "warn"], { cwd: repoRoot, env });
  const out = join(dir, "mint.swbn");
  execFileSync(process.execPath, [join(repoRoot, "scripts/appos.mjs"), "sign", built, "--key", key, "--out", out, "--no-build"], { cwd: repoRoot, env });
  mintBundle = readFileSync(out);
});
test.afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** The sandbox's DID lookups for Mint's apps, from the test dashboard's /mint/ files. */
async function mintDids(page: Page) {
  await page.context().route(
    (url) => url.pathname === "/__appos/did" && (url.searchParams.get("id") ?? "").startsWith("did:web:appos.assistant-ui.workers.dev:mint:"),
    async (route) => {
      const [, , , , store, app] = new URL(route.request().url()).searchParams.get("id")!.split(":");
      const res = await fetch(`${DASHBOARD}/mint/${store}/${app}/did.json`);
      await route.fulfill({ status: res.status, json: await res.json(), headers: { "cache-control": "no-store" } });
    },
  );
}

function hello(text: string, version: string) {
  return packFiles([
    { path: "/index.html", body: `<!doctype html><link rel="manifest" href="/manifest.json"><h1>Hello ${text}</h1>` },
    { path: "/manifest.json", body: JSON.stringify({ name: "Hello", version }) },
  ]);
}

async function deploy(token: string, bytes: Uint8Array) {
  const res = await fetch(`${DASHBOARD}/api/cloud/cli/mint/deploy?app=hello`, { method: "POST", headers: { authorization: `Bearer ${token}` }, body: bytes as BodyInit });
  expect(res.status, await res.clone().text()).toBe(200);
  return ((await res.json()) as { deployment: { id: string; links: { open: string } } }).deployment;
}

test("make a store, promote a deploy and roll back from the page; a deploy's link opens it in appOS", { tag: "@e2e" }, async ({ page }) => {
  test.setTimeout(150_000);
  await mintDids(page);
  const sub = `mint-${uniq()}`;
  await signInToCloud(page, sub);
  await dropFile(page, "mint.swbn", mintBundle);
  await expect(page.getByText("Added Mint")).toBeVisible();
  await clickApp(page, "Mint");
  const app = appFrame(page);

  // No store yet: the page offers to make one, and shows the CLI's line.
  const store = `s-${uniq()}`;
  await app.getByLabel("Store name").fill(store);
  await app.getByRole("button", { name: "Make it" }).click();
  await expect(app.getByText(`Store ${store}`)).toBeVisible();
  await expect(app.getByText("No apps yet. Deploy one from your terminal.")).toBeVisible();

  // Two deploys from the CLI (its route), then the page.
  const token = await auiToken(sub);
  const d1 = await deploy(token, hello("one", "1.0.0"));
  await deploy(token, hello("two", "2.0.0"));
  await page.reload();
  await clickApp(page, "Mint");
  await expect(app.getByText("hello · not in production yet · 2 deploys")).toBeVisible();
  await app.getByRole("button", { name: "Deploys", exact: true }).click();
  const build = (n: number) => app.getByRole("article", { name: `Build ${n}` });
  await expect(build(2)).toContainText("2.0.0 (2)");
  await build(1).getByRole("button", { name: "Promote" }).click();
  await expect(build(1)).toContainText("Production");
  await build(2).getByRole("button", { name: "Promote" }).click();
  await expect(build(2)).toContainText("Production");
  await expect(build(1)).not.toContainText("Production");
  // Roll back: build 1's contents as build 3.
  await app.getByRole("button", { name: "Roll back" }).click();
  await expect(build(3)).toContainText("1.0.0 (3)");
  await expect(build(3)).toContainText("Production");
  await expect(build(3)).toContainText("rollback to build 1");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/mint-deploys.png` });
  await app.getByRole("button", { name: "All apps" }).click();
  await expect(app.getByText("hello · production 1.0.0 (3) · 3 deploys")).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/mint-apps.png` });

  // A deploy's link: an install link to that build, which opens it in appOS as the app Mint signed. Its build is on
  // production's address, which the test dashboard stands in for.
  await page.context().route(/^https:\/\/appos\.assistant-ui\.workers\.dev\/api\/cloud\/bundles\//, async (route) => {
    const u = new URL(route.request().url());
    const range = route.request().headers()["range"];
    const res = await fetch(`${DASHBOARD}${u.pathname}`, { headers: range ? { range } : {} });
    await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()) });
  });
  await page.goto(d1.links.open);
  await expect(appFrame(page).getByRole("heading", { name: "Hello one" })).toBeVisible({ timeout: 30_000 });
});

test("Mint is in the App Store, and opens from it", { tag: "@e2e" }, async ({ page }) => {
  test.setTimeout(120_000);
  // Its DID document, as production serves it (public/apps/mint/did.json): to the sandbox, and to the cloud, which
  // deploys its LiveWorker.
  const MINT = "did:web:appos.assistant-ui.workers.dev:apps:mint";
  const doc = JSON.parse(readFileSync(join(repoRoot, "public/apps/mint/did.json"), "utf8"));
  await mockRoute("https://appos.assistant-ui.workers.dev/apps/mint/did.json", doc);
  await page.context().route(
    (url) => url.pathname === "/__appos/did" && url.searchParams.get("id") === MINT,
    (route) => route.fulfill({ json: doc, headers: { "cache-control": "no-store" } }),
  );
  await signInToCloud(page, "alice");
  await clickApp(page, "App Store");
  const store = page.locator(".app-pane.active.store-pane");
  await expect(store.locator(".store-row", { hasText: "Mint" })).toContainText("Your own app store");
  await store.getByRole("button", { name: "Open Mint" }).click();
  const app = appFrame(page);
  await expect(app.getByRole("heading", { level: 1, name: "Mint" })).toBeVisible({ timeout: 30_000 });
  // alice's store: none yet, or the one an earlier try made.
  await expect(app.getByRole("heading", { name: "Make your store" }).or(app.getByText(/^Store /))).toBeVisible();
});
