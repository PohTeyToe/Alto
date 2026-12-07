import { test, type Browser, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { join, resolve } from "node:path";
import { closeActiveTab, clickApp, appFrame } from "./helpers";
import { median } from "./timing";

// Cold start and reopen of real App Store apps (AUI-745), served from a static host with Range, at a given latency and
// bandwidth: downloading the whole bundle and installing it (how the store's Get worked) against Open, which reads the
// app by range from the host (src/lib/hosted.ts). A measurement, not a check: it runs only with APPOS_STORE_PERF=1,
// alone (it serves on the range host's port, which range.spec.ts uses too).
//   APPOS_STORE_PERF=1 npx playwright test --project=main tests/e2e/store-perf.spec.ts
test.skip(!process.env.APPOS_STORE_PERF, "a measurement: APPOS_STORE_PERF=1");

const ROOT = resolve(import.meta.dirname, "../..");
const PORT = Number(process.env.APPOS_RANGE_PORT ?? 10194);
const HOST = `http://127.0.0.1:${PORT}`;
const APPS = ["docs", "markdown", "files", "lightbox"];

interface StoreApp {
  dir: string;
  did: string;
  name: string;
  bytes: Buffer;
  didDoc?: unknown;
}
const catalog = (JSON.parse(readFileSync(join(ROOT, "public/apps/catalog.json"), "utf8")) as { apps: { id: string; name: string; feed: string; bundle: string }[] }).apps;
const apps: StoreApp[] = APPS.map((dir) => {
  const c = catalog.find((a) => a.bundle.startsWith(`${dir}/`))!;
  const feed = JSON.parse(readFileSync(join(ROOT, "public/apps", c.feed), "utf8")) as { versions: { build?: number; src: string }[] };
  const newest = [...feed.versions].sort((a, b) => (b.build ?? 0) - (a.build ?? 0))[0]!;
  const doc = [join(ROOT, "public/apps", dir, "did.json"), join(ROOT, "apps", dir, "did.json")].find((p) => {
    try {
      return readFileSync(p);
    } catch {
      return false;
    }
  });
  return { dir, did: c.id, name: c.name, bytes: readFileSync(join(ROOT, "public/apps", dir, newest.src)), ...(doc && { didDoc: JSON.parse(readFileSync(doc, "utf8")) }) };
});

let latency = 0;
let bytesPerSecond = Infinity;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
let server: Server;

test.beforeAll(async () => {
  server = createServer(async (req, res) => {
    const app = apps.find((a) => req.url === `/store/${a.dir}.swbn`);
    const cors = { "access-control-allow-origin": "*", "access-control-expose-headers": "content-range, content-length, accept-ranges" };
    if (!app) return void res.writeHead(404, cors).end();
    const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? "");
    const size = app.bytes.length;
    const start = m ? Number(m[1]) : 0;
    const end = m ? Math.min(m[2] ? Number(m[2]) + 1 : size, size) : size;
    const body = app.bytes.subarray(start, end);
    await wait(latency + (Number.isFinite(bytesPerSecond) ? (body.length / bytesPerSecond) * 1000 : 0));
    res.writeHead(m ? 206 : 200, {
      ...cors,
      "accept-ranges": "bytes",
      "content-type": "application/octet-stream",
      "content-length": String(body.length),
      ...(m && { "content-range": `bytes ${start}-${end - 1}/${size}` }),
    });
    res.end(body);
  });
  await new Promise<void>((r) => server.listen(PORT, "127.0.0.1", r));
});
test.afterAll(() => new Promise<void>((r) => server.close(() => r())));

/** Times to the app's first paint: the first text its page (not appOS's boot page) shows. */
async function probes(page: Page) {
  await page.addInitScript(() => {
    const now = () => performance.timeOrigin + performance.now();
    const w = window as { __apposPaintAt?: number; __apposClickAt?: number };
    if (window.top !== window) {
      if (location.pathname.startsWith("/__appos/")) return;
      const check = () => !w.__apposPaintAt && (document.body?.innerText.trim().length ?? 0) > 0 && (w.__apposPaintAt = now());
      new MutationObserver(check).observe(document, { childList: true, subtree: true, characterData: true });
    } else addEventListener("click", (e) => (e.target as Element | null)?.closest?.(".app-icon") && (w.__apposClickAt = now()), true);
  });
  for (const a of apps) {
    if (a.didDoc) await page.route((u) => u.pathname === "/__appos/did" && u.searchParams.get("id") === a.did, (r) => r.fulfill({ json: a.didDoc, headers: { "cache-control": "no-store" } }));
  }
  // No update feeds: both ways would wait on the same check.
  await page.route((u) => u.pathname === "/__appos/fetch-update", (r) => r.fulfill({ status: 404, json: { error: "no feed" }, headers: { "access-control-allow-origin": "*" } }));
}

async function paintAt(page: Page): Promise<number> {
  for (let i = 0; i < 400; i++) {
    for (const f of page.frames().filter((x) => x.parentFrame() === page.mainFrame())) {
      const at = await f.evaluate(() => (window as { __apposPaintAt?: number }).__apposPaintAt).catch(() => undefined);
      if (at) return at;
    }
    await wait(25);
  }
  throw new Error("The app never painted.");
}

/** From the shell's ask to the app's first paint, by `how`. */
async function open(page: Page, url: string, how: "download" | "open"): Promise<number> {
  const t0 = await page.evaluate(
    async ([u, h]) => {
      const t = performance.timeOrigin + performance.now();
      const { fetchBundle, installBundle } = (await import("/src/lib/apps.ts" as string)) as typeof import("../../src/lib/apps");
      const { installHosted } = (await import("/src/lib/hosted.ts" as string)) as typeof import("../../src/lib/hosted");
      const { openApp } = (await import("/src/lib/files.ts" as string)) as typeof import("../../src/lib/files");
      const app = h === "open" ? (await installHosted(u))! : await installBundle(await fetchBundle(u), { kind: "url", value: u });
      history.pushState({}, "", `/apps/${await openApp(app.id)}`);
      dispatchEvent(new PopStateEvent("popstate"));
      return t;
    },
    [url, how] as const,
  );
  return Math.round((await paintAt(page)) - t0);
}

async function runs(browser: Browser, baseURL: string, app: StoreApp, how: "download" | "open", n: number) {
  const cold: number[] = [];
  const reopen: number[] = [];
  for (let i = 0; i < n; i++) {
    const context = await browser.newContext({ baseURL });
    const page = await context.newPage();
    await probes(page);
    await page.goto("/");
    await page.locator(".shell > .main").waitFor();
    cold.push(await open(page, `${HOST}/store/${app.dir}.swbn`, how));
    await appFrame(page).locator("body").waitFor();
    await closeActiveTab(page);
    await clickApp(page, app.name);
    const clickAt = await page.evaluate(() => (window as { __apposClickAt?: number }).__apposClickAt!);
    reopen.push(Math.round((await paintAt(page)) - clickAt));
    await context.close();
  }
  return { cold: median(cold), reopen: median(reopen), all: { cold, reopen } };
}

test("store apps: download and install vs Open by range", async ({ browser, baseURL }) => {
  test.setTimeout(900_000);
  const n = Number(process.env.APPOS_STORE_RUNS ?? 5);
  const rows: string[] = [];
  for (const [label, ms, bps] of [
    ["localhost", 0, Infinity],
    ["20 ms, 50 Mbit/s", 20, 50e6 / 8],
    ["80 ms, 10 Mbit/s", 80, 10e6 / 8],
  ] as const) {
    latency = ms;
    bytesPerSecond = bps;
    for (const app of apps) {
      const before = await runs(browser, baseURL!, app, "download", n);
      const after = await runs(browser, baseURL!, app, "open", n);
      rows.push(`${label} | ${app.name} (${(app.bytes.length / 1e6).toFixed(2)} MB) | download: ${before.cold} ms cold, ${before.reopen} ms reopen | open: ${after.cold} ms cold, ${after.reopen} ms reopen`);
      console.log(rows.at(-1), JSON.stringify({ before: before.all, after: after.all }));
    }
  }
  console.log(`[store] first paint, median of ${n}:\n${rows.join("\n")}`);
});
