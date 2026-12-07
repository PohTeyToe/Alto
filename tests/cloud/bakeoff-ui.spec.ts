// An app's page in appOS's URL (src/lib/app-url.ts), with Bakeoff (apps/bakeoff) against the local cloud, built as its
// publish builds it: going to a run puts the run's path in the address bar, a reload lands on the same run, and back
// and forward move the app with the URL. No runner: a run started from the page stays queued.
import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { appFrame, clickApp, dropFile, newFromStart, signInToCloud } from "../e2e/helpers";

const repoRoot = resolve(import.meta.dirname, "../..");
const uniq = () => Math.random().toString(36).slice(2, 10);
let dir: string;
let bundle: Buffer;

test.beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "bakeoff-ui-"));
  const key = join(dir, "key.pem");
  const keygen = execFileSync(process.execPath, [join(repoRoot, "scripts/appos.mjs"), "keygen", key], { encoding: "utf8" });
  const did = /did:key:\S+/.exec(keygen)![0];
  // Its own build folder: other suites build apps at the same time.
  const built = join(dir, "dist");
  const env = { ...process.env, INIT_CWD: repoRoot, APPOS_BAKEOFF_DID: did, APPOS_BAKEOFF_VERSION: "0.0.1", APPOS_BAKEOFF_BUILD: "1", APPOS_BAKEOFF_OUT: built };
  execFileSync(process.execPath, [join(repoRoot, "node_modules/vite/bin/vite.js"), "build", "--bypass-lock", "-c", "apps/bakeoff/vite.config.ts", "--logLevel", "warn"], { cwd: repoRoot, env });
  const out = join(dir, "bakeoff.swbn");
  execFileSync(process.execPath, [join(repoRoot, "scripts/appos.mjs"), "sign", built, "--key", key, "--out", out, "--no-build"], { cwd: repoRoot, env });
  bundle = readFileSync(out);
});
test.afterAll(() => rmSync(dir, { recursive: true, force: true }));

test("a run's page is in appOS's URL: a reload lands on it, and back and forward follow it", { tag: "@e2e" }, async ({ page }) => {
  test.setTimeout(120_000);
  await signInToCloud(page, `simon-${uniq()}`);
  await dropFile(page, "bakeoff.swbn", bundle);
  await expect(page.getByText("Added Bakeoff")).toBeVisible();
  await clickApp(page, "Bakeoff");
  await newFromStart(page, "Bakeoff");
  const app = appFrame(page);

  // The app's root is the file's own URL.
  await expect(app.getByRole("form", { name: "New run" })).toBeVisible();
  const file = new URL(page.url()).pathname;
  expect(file).toMatch(/^\/apps\/[^/]+$/);

  // Starting a run goes to its page, and the address bar follows.
  await app.getByRole("textbox", { name: "Prompt" }).fill("Say hello");
  await app.getByRole("button", { name: "Run" }).click();
  await expect(app.getByRole("heading", { name: "Run 1" })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`${file}/runs/1$`));

  // A reload, as a copied link or a new tab: the same run, of the same file.
  await page.reload();
  await expect(appFrame(page).getByRole("heading", { name: "Run 1" })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`${file}/runs/1$`));

  // The app's own link back to the runs, then the browser's back and forward.
  await appFrame(page).getByRole("link", { name: "Bakeoff" }).click();
  await expect(appFrame(page).getByRole("form", { name: "New run" })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`${file}$`));
  await page.goBack();
  await expect(appFrame(page).getByRole("heading", { name: "Run 1" })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`${file}/runs/1$`));
  await page.goForward();
  await expect(appFrame(page).getByRole("form", { name: "New run" })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`${file}$`));

  // Another page of the shell and back: the app is still on its page, and the URL says so.
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`${file}/runs/1$`));
  await page.goto("/");
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`${file}/runs/1$`));
  await expect(appFrame(page).getByRole("heading", { name: "Run 1" })).toBeVisible();
});
