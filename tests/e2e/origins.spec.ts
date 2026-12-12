// An installed app's move to its salted origin (src/lib/origins.ts, sandbox/src/move.ts; AUI-844 step 6), on a
// profile from before the change: the app ran on its id's own origin and keeps data there, in every kind of storage.
import { chromium, expect, test as base, webkit, type Page } from "@playwright/test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BundleBuilder } from "wbn";
import { DASHBOARD, appFrame, dropFile, openApps, originForLabel } from "./helpers";

/** An app that writes every kind of storage on ?write, and shows what it holds, and what it can see of its address. */
function probeBundle(): Uint8Array {
  const html = `<!doctype html><title>Probe</title>
<pre id="state">reading</pre><output id="hash"></output><pre id="seen"></pre><pre id="sandbox"></pre>
<script type="module">
const params = new URLSearchParams(location.search);
document.getElementById("hash").textContent = location.hash || "none";
document.getElementById("seen").textContent = JSON.stringify([
  location.href,
  performance.getEntriesByType("navigation").map((e) => e.name),
  document.referrer,
  globalThis.navigation?.entries?.().map((e) => e.url) ?? [],
  history.state,
]);
let step = "start";
const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
async function write() {
  const d = await new Promise((res, rej) => {
    const o = indexedDB.open("probe", 3);
    o.onupgradeneeded = () => {
      const db = o.result;
      db.createObjectStore("items", { keyPath: "id" }).createIndex("by-tag", "tags", { multiEntry: true });
      db.createObjectStore("raw", { autoIncrement: true });
    };
    o.onsuccess = () => res(o.result);
    o.onerror = () => rej(o.error);
  });
  const tx = d.transaction(["items", "raw"], "readwrite");
  for (let i = 0; i < 450; i++) tx.objectStore("items").put({ id: i, tags: ["a", "t" + (i % 3)], at: new Date(1700000000000 + i), map: new Map([["k", i]]) });
  tx.objectStore("raw").put(new Uint8Array([1, 2, 3]).buffer, 1);
  await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
  // WebKit's ephemeral profiles keep no Blob in IndexedDB (these tests use a kept profile, as Safari does).
  step = "blob";
  try {
    const blobs = d.transaction("raw", "readwrite");
    blobs.objectStore("raw").put(new Blob(["hello blob"], { type: "text/plain" }), 2);
    await new Promise((res, rej) => { blobs.oncomplete = res; blobs.onerror = () => rej(blobs.error); blobs.onabort = () => rej(blobs.error); });
  } catch {
    const marker = d.transaction("raw", "readwrite");
    marker.objectStore("raw").put("no blob here", 2);
    await new Promise((res) => (marker.oncomplete = res));
  }
  d.close();
  step = "local"; localStorage.setItem("greeting", "hi");
  step = "cache";
  const cache = await caches.open("probe-cache");
  await cache.put("/data.json", new Response('{"x":1}', { headers: { "content-type": "application/json" } }));
  if (params.get("opaque")) await cache.put("/opaque", await fetch(params.get("opaque"), { mode: "no-cors" }));
  try {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle("notes", { create: true });
    const w = await (await dir.getFileHandle("a.txt", { create: true })).createWritable();
    await w.write("opfs text");
    await w.close();
  } catch {}
  // In a frame inside another site, the browser may keep only a partitioned cookie.
  document.cookie = "flavor=mint; path=/";
  if (!document.cookie.includes("flavor=mint")) document.cookie = "flavor=mint; path=/; Secure; SameSite=None; Partitioned";
}
async function read() {
  const out = {};
  step = "read dbs";
  const names = (await indexedDB.databases()).map((d) => d.name).filter((n) => n !== "appos-sandbox");
  out.dbs = names;
  if (names.includes("probe")) {
    const d = await req(indexedDB.open("probe"));
    const items = d.transaction("items").objectStore("items");
    const one = await req(items.get(7));
    out.items = await req(items.count());
    out.tagged = await req(items.index("by-tag").count("t1"));
    out.item7 = [one.at instanceof Date && one.at.getTime(), one.map instanceof Map && one.map.get("k")];
    const raw = await req(d.transaction("raw").objectStore("raw").getAll());
    out.raw = [Array.from(new Uint8Array(raw[0])), raw[1] instanceof Blob ? await raw[1].text() : raw[1]];
    out.version = d.version;
    d.close();
  }
  step = "read local";
  out.greeting = localStorage.getItem("greeting");
  const cache = (await caches.keys()).includes("probe-cache") ? await caches.open("probe-cache") : null;
  out.cached = cache ? (await (await cache.match("/data.json"))?.text()) ?? null : null;
  const opaque = cache && (await cache.match("/opaque"));
  if (opaque) out.opaque = opaque.type;
  try {
    const root = await navigator.storage.getDirectory();
    out.opfs = await (await (await (await root.getDirectoryHandle("notes")).getFileHandle("a.txt")).getFile()).text();
  } catch { out.opfs = null; }
  out.cookie = document.cookie.includes("flavor=mint");
  return out;
}
async function sandboxMeta() {
  // What the sandbox keeps on this origin: the salt must never be among it.
  try {
    const d = await req(indexedDB.open("appos-sandbox"));
    const meta = d.transaction("meta").objectStore("meta");
    const all = await req(meta.getAll());
    d.close();
    return JSON.stringify(all);
  } catch (e) { return "none"; }
}
(async () => {
  if (params.has("write")) await write();
  document.getElementById("sandbox").textContent = await sandboxMeta();
  document.getElementById("state").textContent = JSON.stringify(await read());
})().catch((e) => (document.getElementById("state").textContent = "error at " + step + ": " + e));
</script>`;
  const b = new BundleBuilder("b2");
  b.addExchange("/", 200, { "content-type": "text/html; charset=utf-8" }, html);
  b.setPrimaryURL("/");
  return b.createBundle();
}

/** What the probe holds after ?write, wherever it runs. */
const WRITTEN_ANY = {
  dbs: ["probe"],
  items: 450,
  tagged: 150,
  item7: [1700000000007, 7],
  raw: [[1, 2, 3], "hello blob"],
  version: 3,
  greeting: "hi",
  cached: '{"x":1}',
  opfs: "opfs text",
  cookie: true,
};
/**
 * Each test on a profile kept on disk, as a person's browser keeps one: WebKit's ephemeral profiles (Playwright's
 * default) keep storage in memory and lose Cache API entries an origin wrote under an earlier page.
 */
const test = base.extend<{ page: Page }>({
  page: async ({ browserName }, use) => {
    const dir = mkdtempSync(join(tmpdir(), "appos-profile-"));
    const context = await (browserName === "webkit" ? webkit : chromium).launchPersistentContext(dir);
    try {
      await use(context.pages()[0] ?? (await context.newPage()));
    } finally {
      await context.close();
      rmSync(dir, { recursive: true, force: true });
    }
  },
});

// Playwright's Linux WebKit, in a profile kept on disk, gives a service worker a frame registered under another site
// another IndexedDB than the frame's pages (CacheStorage they share), so the sandbox's worker finds no app and no app
// runs at all, moved or not. Apple's WebKit (macOS here, as Safari and iOS) runs and moves apps: these run there.
test.skip(({ browserName }) => browserName === "webkit" && process.platform === "linux", "Linux WebKit runs no app in a kept profile");

let WRITTEN = WRITTEN_ANY;
test.beforeEach(({ browserName }) => {
  // WebKit keeps no cookie for a frame inside another site: what an app can't keep doesn't move.
  WRITTEN = browserName === "webkit" ? { ...WRITTEN_ANY, cookie: false } : WRITTEN_ANY;
});
const EMPTY = { dbs: [], greeting: null, cached: null, opfs: null, cookie: false };

interface Record {
  id: string;
  name: string;
  key: string;
  runsOn?: string;
  originMove?: { state: string; reason?: string; to: string; tries?: number };
}

/** Reads, or changes, the probe's record in the shell's IndexedDB. */
async function record(page: Page, change?: (r: Record) => Record): Promise<Record> {
  return page.evaluate(async (fn) => {
    const req = <T,>(r: IDBRequest<T>) => new Promise<T>((res, rej) => ((r.onsuccess = () => res(r.result)), (r.onerror = () => rej(r.error))));
    const d = await req(indexedDB.open("appos"));
    const all = (await req(d.transaction("apps").objectStore("apps").getAll())) as Record[];
    let r = all.find((a) => a.name === "Probe")!;
    if (fn) {
      r = new Function("r", `return (${fn})(r)`)(r);
      await req(d.transaction("apps", "readwrite").objectStore("apps").put(r));
    }
    d.close();
    return r;
  }, change?.toString());
}

/** The shell's salt (src/lib/origins.ts), or null. */
const shellSalt = (page: Page, remove = false) =>
  page.evaluate(async (remove) => {
    const req = <T,>(r: IDBRequest<T>) => new Promise<T>((res, rej) => ((r.onsuccess = () => res(r.result)), (r.onerror = () => rej(r.error))));
    const d = await req(indexedDB.open("appos"));
    const meta = d.transaction("meta", "readwrite").objectStore("meta");
    const salt = (await req(meta.get("origin-salt"))) as string | undefined;
    if (remove) await req(meta.delete("origin-salt"));
    d.close();
    return salt ?? null;
  }, remove);

/** Keeps the probe on its own origin, as before the change (a failed move, out of tries). */
const PIN = `(r) => ({ ...r, runsOn: undefined, originMove: { to: "x", state: "failed", reason: "pinned by the test", at: 0, tries: 99 } })`;
const UNPIN = `(r) => ({ ...r, originMove: undefined, sandbox: undefined })`;

/** Opens the probe at `path` in its live file's tab; resolves to what it holds and the origin it runs on. */
async function openProbe(page: Page, url: string, path = "") {
  await page.goto(`${url}${path}`);
  const state = appFrame(page).locator("#state");
  await expect(state).not.toHaveText("reading", { timeout: 30_000 });
  const src = await page.locator(".app-pane.active:not(.side) iframe.app-frame").getAttribute("src");
  return { state: JSON.parse((await state.textContent())!), origin: new URL(src!).origin };
}

/** Installs the probe, pinned to its own origin, and gives the address of its tab. */
async function installProbe(page: Page): Promise<string> {
  await page.goto(DASHBOARD);
  await dropFile(page, "probe.wbn", probeBundle());
  await expect(page.getByText("Added Probe")).toBeVisible();
  await record(page, eval(PIN));
  await (await openApps(page)).getByRole("button", { name: "Probe", exact: true }).click();
  await expect(page).toHaveURL(/\/apps\/[\w-]+$/);
  return page.url();
}

test("an app's data moves from its own origin to its salted one, all of it, and stays on the old one too", async ({ page }) => {
  test.setTimeout(120_000);
  const url = await installProbe(page);
  const { key } = await record(page);

  // Before: it runs on its own origin, and keeps data there.
  const before = await openProbe(page, url, "/?write");
  expect(before.origin).toBe(originForLabel(key));
  expect(before.state).toEqual(WRITTEN);


  // The change: its next open moves it, with its data.
  await record(page, eval(UNPIN));
  const after = await openProbe(page, url);
  const moved = await record(page);
  expect(moved.originMove).toMatchObject({ state: "moved" });
  expect(moved.runsOn).toMatch(/^[a-z2-7]{52}$/);
  expect(moved.runsOn).not.toBe(key);
  expect(after.origin).toBe(originForLabel(moved.runsOn!));
  expect(after.state).toEqual(WRITTEN);

  // The salt never reaches the app: not in its address, its history, its referrer, nor what the sandbox keeps there.
  const salt = (await shellSalt(page))!;
  expect(salt).toMatch(/^[A-Za-z0-9_-]{43}$/);
  for (const id of ["#seen", "#sandbox"]) {
    const text = (await appFrame(page).locator(id).textContent())!;
    expect(text).not.toContain(salt);
    expect(text).not.toContain("appos=");
  }

  // A hash-routed app's deep link survives, on the boot page's way and on a quick open.
  await record(page, (r) => ({ ...r, sandbox: undefined }));
  await page.goto(`${url}/#/deep/route?x=1`);
  await expect(appFrame(page).locator("#hash")).toHaveText("#/deep/route?x=1");
  await page.goto(`${url}/#/again`);
  await expect(appFrame(page).locator("#hash")).toHaveText("#/again");

  // The old origin keeps its data: rolling back finds it there.
  await record(page, eval(PIN));
  const back = await openProbe(page, url);
  expect(back.origin).toBe(originForLabel(key));
  expect(back.state).toEqual(WRITTEN);
});

test("appOS that lost its own storage but not its apps' gets its salt back, and the app its data", async ({ page }) => {
  test.setTimeout(120_000);
  const url = await installProbe(page);
  await openProbe(page, url, "/?write");
  await record(page, eval(UNPIN));
  await openProbe(page, url);
  const { runsOn } = await record(page);

  // As after appOS's IndexedDB was cleared and the app added again: no salt, no record of the move.
  const salt = await shellSalt(page, true);
  await record(page, (r) => ({ ...r, runsOn: undefined, originMove: undefined, sandbox: undefined }));
  const again = await openProbe(page, url);
  expect(await shellSalt(page)).toBe(salt);
  expect((await record(page)).runsOn).toBe(runsOn);
  expect(again.origin).toBe(originForLabel(runsOn!));
  expect(again.state).toEqual(WRITTEN);
});

test("an app whose data can't all be copied stays on its own origin, with its data, and says why", async ({ page, browserName }) => {
  test.setTimeout(120_000);
  const url = await installProbe(page);
  const { key } = await record(page);
  // A cached response from another origin is opaque: nothing can read it to copy it.
  const before = await openProbe(page, url, `/?write&opaque=${encodeURIComponent(`${DASHBOARD}/`)}`);
  expect(before.state).toEqual({ ...WRITTEN, opaque: "opaque" });

  await record(page, eval(UNPIN));
  const after = await openProbe(page, url);
  const r = await record(page);
  expect(r.runsOn).toBeUndefined();
  expect(r.originMove).toMatchObject({ state: "failed", tries: 1 });
  expect(r.originMove!.reason).toMatch(/can't be copied/);
  expect(after.origin).toBe(originForLabel(key));
  expect(after.state).toEqual({ ...WRITTEN, opaque: "opaque" });

  // The salted origin it would have moved to holds nothing of it.
  await record(page, (rec) => ({ ...rec, runsOn: rec.originMove!.to, originMove: { ...rec.originMove!, tries: 99 }, sandbox: undefined }));
  const empty = await openProbe(page, url);
  expect(empty.state).toMatchObject(EMPTY);
  void browserName;
});
