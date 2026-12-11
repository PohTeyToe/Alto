import { expect, test, type Browser, type Page } from "@playwright/test";
import crypto from "node:crypto";
import { createServer, type Server } from "node:http";
import { didKeyFor } from "../../src/lib/swbn/identity";
import { signBundle } from "../../src/lib/swbn/integrity";
import { packFiles } from "../../src/lib/pack";
import { CHUNK_SIZE } from "../../src/lib/swbn/range";
import { activeTab, appFrame, closeActiveTab, openMenu, appOrigin, SANDBOX_BASE } from "./helpers";
import { installTimingProbes, median, timeOpen } from "./timing";

// Range-loaded bundles (src/lib/swbn/range.ts): a signed .swbn on a plain
// static server, on another origin, opened by its URL. The sandbox reads its
// head, checks it like an install, and serves each file by a range read
// checked against the bundle's signed file list. Locally the host is
// http://127.0.0.1:10194, which the dev servers accept
// (VITE_APPOS_DEV_REMOTE_ORIGINS, playwright.config.ts); the deployed sandbox
// takes only public https hosts.
const PORT = Number(process.env.APPOS_RANGE_PORT ?? 10194);
const HOST = `http://127.0.0.1:${PORT}`;

const CLIP = new Uint8Array(crypto.randomBytes(6 * CHUNK_SIZE + 777));
const SEEK = { start: 2_100_000, end: 3_200_000 }; // across chunks 2 and 3
const sha = (b: Uint8Array) => crypto.createHash("sha256").update(b).digest("hex");

const key = crypto.generateKeyPairSync("ed25519").privateKey;
const raw = new Uint8Array(Buffer.from(crypto.createPublicKey(key).export({ format: "jwk" }).x!, "base64url"));
const DID = didKeyFor(raw);
const signer = { key: { type: "ed25519" as const, raw }, sign: async (d: Uint8Array) => new Uint8Array(crypto.sign(null, d, key)) };

const APP_JS = `
const $ = (id) => document.getElementById(id);
const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
fetch("data.json").then((r) => r.json()).then((d) => ($("data").textContent = d.hello));
if (document.body.dataset.seek) {
  fetch("media/clip.bin", { headers: { range: "bytes=${SEEK.start}-${SEEK.end - 1}" } })
    .then(async (r) => {
      const b = await r.arrayBuffer();
      $("seek").textContent = r.status + " " + r.headers.get("content-type") + " " + b.byteLength + " " + hex(await crypto.subtle.digest("SHA-256", b));
    })
    .catch(() => ($("seek").textContent = "seek failed"));
}`;

/** The sample app: a page, its manifest and icon, a script, data, and (with media) a 6 MB clip it seeks into. */
function app(name: string, media: boolean) {
  const files = [
    {
      path: "/index.html",
      body: `<!doctype html><html><head><title>${name}</title><link rel="manifest" href="manifest.webmanifest"><link rel="icon" href="icon.svg">
<script src="app.js" defer></script></head><body${media ? " data-seek=1" : ""}><h1>${name}</h1><p id="data">…</p><p id="seek"></p><button>Add</button></body></html>`,
    },
    { path: "/manifest.webmanifest", body: JSON.stringify({ name, version: "1.0.0", appos: { build: 1 }, icons: [{ src: "icon.svg", sizes: "any" }] }) },
    { path: "/icon.svg", body: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#3b82f6"/></svg>` },
    { path: "/app.js", body: APP_JS },
    { path: "/data.json", body: JSON.stringify({ hello: "checked by range" }) },
    ...(media ? [{ path: "/media/clip.bin", body: CLIP }] : []),
  ];
  return signBundle(packFiles(files), DID, [signer]);
}

interface Hit {
  path: string;
  method: string;
  range?: string;
  status: number;
  bytes: number;
}

/** What the host serves, by path, and how: Range or not, latency and bandwidth. */
const served = new Map<string, { bytes: Uint8Array; ranges: boolean }>();
let latency = 0;
let bytesPerSecond = Infinity;
const hits: Hit[] = [];
let server: Server;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

test.beforeAll(async () => {
  const good = await app("Range Demo", true);
  // The same bundle with one byte of the clip changed, inside the seek.
  const tampered = good.slice();
  const at = Buffer.from(good).indexOf(Buffer.from(CLIP.subarray(0, 64)));
  tampered[at + 2_500_000] ^= 1;
  served.set("/apps/demo.swbn", { bytes: good, ranges: true });
  served.set("/tampered/demo.swbn", { bytes: tampered, ranges: true });
  served.set("/plain/demo.swbn", { bytes: good, ranges: false });
  served.set("/apps/small.swbn", { bytes: await app("Range Small", false), ranges: true });

  // A plain static file server: Range in, 206 out, and CORS. Nothing appOS-specific.
  server = createServer(async (req, res) => {
    const path = (req.url ?? "/").split("?")[0];
    const file = served.get(path);
    res.setHeader("access-control-allow-origin", "*");
    res.setHeader("access-control-allow-headers", "range");
    res.setHeader("access-control-expose-headers", "content-range, content-length, accept-ranges");
    const hit: Hit = { path, method: req.method ?? "GET", status: 200, bytes: 0, ...(req.headers.range ? { range: req.headers.range } : {}) };
    hits.push(hit);
    await wait(latency);
    if (req.method === "OPTIONS") {
      res.writeHead((hit.status = 204)).end();
      return;
    }
    if (!file) {
      res.writeHead((hit.status = 404)).end("not found");
      return;
    }
    let body = file.bytes;
    const m = file.ranges ? /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? "") : null;
    if (m) {
      const start = Number(m[1]);
      const end = Math.min(body.length, m[2] ? Number(m[2]) + 1 : body.length);
      res.writeHead((hit.status = 206), {
        "content-type": "application/octet-stream",
        "content-range": `bytes ${start}-${end - 1}/${body.length}`,
        "content-length": end - start,
        "accept-ranges": "bytes",
      });
      body = body.subarray(start, end);
    } else {
      res.writeHead(200, { "content-type": "application/octet-stream", "content-length": body.length, ...(file.ranges ? { "accept-ranges": "bytes" } : {}) });
    }
    hit.bytes = body.length;
    // Bandwidth: 64 KB at a time.
    for (let i = 0; i < body.length; i += 65536) {
      res.write(body.subarray(i, i + 65536));
      if (bytesPerSecond !== Infinity) await wait((65536 / bytesPerSecond) * 1000);
    }
    res.end();
  });
  await new Promise<void>((r) => server.listen(PORT, "127.0.0.1", r));
});

test.afterAll(async () => {
  await new Promise((r) => server.close(r));
});

test.beforeEach(() => {
  hits.length = 0;
  latency = 0;
  bytesPerSecond = Infinity;
});

/** Opens a bundle URL through Open by URL. Returns ms from the click on Open to the app's first render. */
async function openByUrl(page: Page, url: string): Promise<number> {
  const menu = await openMenu(page);
  await menu.getByRole("menuitem", { name: "Open by URL…" }).click();
  const sheet = page.getByRole("dialog", { name: "Open by URL" });
  await sheet.getByLabel("App URL").fill(url);
  const t0 = await page.evaluate(() => performance.timeOrigin + performance.now());
  await sheet.getByRole("button", { name: "Open" }).click();
  return firstRender(page, t0);
}

/** An install link: the app its host serves, pinned to the build there (src/lib/hosted.ts). */
async function installByLink(page: Page, url: string): Promise<number> {
  const t0 = await page.evaluate((u) => {
    history.pushState({}, "", `/?install=${encodeURIComponent(u)}`);
    dispatchEvent(new PopStateEvent("popstate"));
    return performance.timeOrigin + performance.now();
  }, url);
  return firstRender(page, t0);
}

/** The path before hosts served apps: the whole bundle downloaded, installed here, then opened. */
async function downloadAndOpen(page: Page, url: string): Promise<number> {
  const t0 = await page.evaluate(async (u) => {
    const t = performance.timeOrigin + performance.now();
    const { fetchBundle, installBundle } = (await import("/src/lib/apps.ts" as string)) as typeof import("../../src/lib/apps");
    const { openApp } = (await import("/src/lib/files.ts" as string)) as typeof import("../../src/lib/files");
    const app = await installBundle(await fetchBundle(u), { kind: "url", value: u });
    history.pushState({}, "", `/apps/${await openApp(app.id)}`);
    dispatchEvent(new PopStateEvent("popstate"));
    return t;
  }, url);
  return firstRender(page, t0);
}

async function firstRender(page: Page, t0: number): Promise<number> {
  await appFrame(page).getByRole("button", { name: "Add" }).waitFor({ state: "visible", timeout: 20_000 });
  const frame = page.frames().find((f) => f.parentFrame() === page.mainFrame() && f.url().includes(".localhost"))!;
  return Math.round((await frame.evaluate(() => window.__apposAddAt!)) - t0);
}

test("the sandbox under test is this tree's", async ({ request }) => {
  // A worktree's run can silently reuse another checkout's servers; this sandbox must have range loading.
  const sw = await request.get(`${SANDBOX_BASE}/__appos/sw.js`);
  expect(await sw.text()).toContain("appos:range-read");
});

test("a signed bundle on a static host loads by range reads, checked against its signed list", async ({ page }) => {
  await page.goto("/");
  await openByUrl(page, `${HOST}/apps/demo.swbn`);
  const frame = appFrame(page);
  await expect(frame.getByRole("heading", { name: "Range Demo" })).toBeVisible();
  await expect(frame.locator("#data")).toHaveText("checked by range");
  // Seeking into the middle of the 6 MB clip: exactly those bytes, with the signed list's content type.
  const want = CLIP.subarray(SEEK.start, SEEK.end);
  await expect(frame.locator("#seek")).toHaveText(`206 application/octet-stream ${want.length} ${sha(want)}`);

  const tab = activeTab(page);
  await expect(tab).toContainText("Range Demo");
  await expect(tab).toHaveAttribute("data-open-path", "boot-range");
  // Its origin is its DID's in this appOS (salted, src/lib/origins.ts), as for an installed bundle: the host's origin plays no part.
  await expect(tab).toHaveAttribute("data-sandbox-origin", await appOrigin(page, DID));

  // Only range reads reached the host, and far less than the bundle.
  const gets = hits.filter((h) => h.method === "GET" && h.path === "/apps/demo.swbn");
  expect(gets.length).toBeGreaterThan(2);
  expect(gets.every((h) => h.status === 206 && h.range)).toBe(true);
  const total = served.get("/apps/demo.swbn")!.bytes.length;
  const read = gets.reduce((n, h) => n + h.bytes, 0);
  console.log(`[range] ${gets.length} range reads, ${read} of ${total} bytes; preflights: ${hits.filter((h) => h.method === "OPTIONS").length}`);
  expect(read).toBeLessThan(total / 2);

  // A reload is served from the sandbox's cache of checked bytes: the host sees only the fresh head read.
  hits.length = 0;
  await page.reload();
  await expect(appFrame(page).locator("#seek")).toHaveText(`206 application/octet-stream ${want.length} ${sha(want)}`);
  const again = hits.filter((h) => h.method === "GET");
  expect(again.length).toBeLessThanOrEqual(2);
});

test("a tampered byte never reaches the page", async ({ page }) => {
  await page.goto("/");
  await openByUrl(page, `${HOST}/tampered/demo.swbn`);
  const frame = appFrame(page);
  // Everything else is intact and loads; the seek covers the changed chunk, so its stream errors.
  await expect(frame.locator("#data")).toHaveText("checked by range");
  await expect(frame.locator("#seek")).toHaveText("seek failed");
});

test("a host without Range support still works: the bundle is read whole once, and still checked", async ({ page }) => {
  await page.goto("/");
  await openByUrl(page, `${HOST}/plain/demo.swbn`);
  const want = CLIP.subarray(SEEK.start, SEEK.end);
  await expect(appFrame(page).locator("#seek")).toHaveText(`206 application/octet-stream ${want.length} ${sha(want)}`);
  // One whole read by the dashboard (name and icon), one by the sandbox; none per file.
  const gets = hits.filter((h) => h.method === "GET" && h.path === "/plain/demo.swbn");
  expect(gets.every((h) => h.status === 200)).toBe(true);
  expect(gets.length).toBeLessThanOrEqual(2);
});

/**
 * Cold opens (a new browser profile each: no service worker, no caches) of
 * each path, then a warm reopen from Apps in the same profile; medians of `n`.
 */
async function coldStarts(browser: Browser, baseURL: string, path: string, how: "range" | "link" | "download", n: number) {
  const cold: number[] = [];
  const warm: number[] = [];
  for (let i = 0; i < n; i++) {
    const context = await browser.newContext({ baseURL });
    const page = await context.newPage();
    await installTimingProbes(page);
    await page.goto("/");
    await page.locator(".shell > .main").waitFor();
    const open = { range: openByUrl, link: installByLink, download: downloadAndOpen }[how];
    cold.push(await open(page, `${HOST}${path}`));
    const name = (await activeTab(page).textContent())!.includes("Small") ? "Range Small" : "Range Demo";
    await closeActiveTab(page);
    warm.push(await timeOpen(page, name));
    await context.close();
  }
  return `${median(cold)} ms cold ${JSON.stringify(cold)}, ${median(warm)} ms warm ${JSON.stringify(warm)}`;
}

test("cold start: range reads from a static host vs downloading the bundle", async ({ browser, baseURL }) => {
  test.setTimeout(240_000);
  const n = Number(process.env.APPOS_RANGE_RUNS ?? 5);
  const rows: string[] = [];
  for (const [label, ms, bps] of [
    ["localhost", 0, Infinity],
    ["20 ms, 50 Mbit/s", 20, 50e6 / 8],
  ] as const) {
    latency = ms;
    bytesPerSecond = bps;
    for (const [what, path] of [
      ["app with 6 MB of media", "/apps/demo.swbn"],
      ["small app", "/apps/small.swbn"],
    ]) {
      const range = await coldStarts(browser, baseURL!, path, "range", n);
      const link = await coldStarts(browser, baseURL!, path, "link", n);
      const download = await coldStarts(browser, baseURL!, path, "download", n);
      rows.push(`${label} | ${what} (${served.get(path)!.bytes.length} B) | open by URL ${range} | install link (pinned) ${link} | download ${download}`);
    }
  }
  console.log(`[range] cold start to first render, median of ${n}:\n${rows.join("\n")}`);
});
