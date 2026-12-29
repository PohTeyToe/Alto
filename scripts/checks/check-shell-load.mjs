#!/usr/bin/env node
// A look at the built shell (workers/dashboard/dist) opened under its real address in a headless Chromium, and an
// app's tab opened in it, as a visitor signed out opens one. A build can pass and the page still throw as it draws (Dec
// 29: a constant read three lines above its declaration in the app's pane; every app tab was broken for two minutes).
// It fails when the page throws, the tab crashes, the shell reports an error of its own, or the app never shows. After a
// landing that changed what the shell is built from, it runs on the landed commit (check-landed-shell.mjs); no landing waits.
//
// Only the build's own files are local: the page and /assets/. The app, its DID document and the cloud's answers are
// the live site's, read only (every write is refused here, and the shell's own reports never leave: they are what the
// check reads). So it needs the network: a site that can't be reached is said and is no failure, since nothing was seen.
//
//   node scripts/checks/check-shell-load.mjs [<dist>]     "shell load check: an app's tab opened …"; exit 3
//                                                       when it doesn't, anything else when it couldn't look (no browser, no
//                                                       network; 1 is also Node's own for a script that crashes), with why
//   import { checkShellLoad } from "./check-shell-load.mjs"  → { problems, unreachable, ms }
import { existsSync, readFileSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { chromium } from "playwright";

const SITE = "https://alto-os.com";
/** An app of Alto's own that opens for anyone, on a file of this device. */
const APP = "/a/did:web:alto-os.com:apps:canvas";
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".br": "application/octet-stream" };
/** What the shell reports that is no error of its own. */
const NO_ERROR = new Set(["console-warn"]);

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
/** `promise`'s value, or undefined after `ms` or when it fails: a page that hangs answers nothing (as infra/health has it). */
const within = (ms, promise) => Promise.race([promise.catch(() => undefined), wait(ms)]);

/** Throws only when it couldn't look: nothing built, no browser. Whatever the page does or doesn't do is an answer. */
export async function checkShellLoad(dist = "workers/dashboard/dist", { timeoutMs = 8000 } = {}) {
  dist = resolve(dist);
  if (!existsSync(join(dist, "index.html"))) throw new Error(`${dist} has no index.html: build the shell first (pnpm dashboard:build:shell)`);
  const problems = [];
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ reducedMotion: "reduce", serviceWorkers: "block" });
    await context.route(`${SITE}/**`, (route) => {
      const request = route.request();
      const path = decodeURIComponent(new URL(request.url()).pathname);
      if (/^\/api\/.*(report|timings)/.test(path)) {
        try {
          for (const r of JSON.parse(request.postData() ?? "{}").reports ?? []) if (/error/.test(path) && !NO_ERROR.has(r.code)) problems.push(`the shell reported an error of its own: ${r.code}${r.message ? ` (${String(r.message).slice(0, 120)})` : ""}`);
        } catch {}
        return route.fulfill({ status: 204 });
      }
      const file = request.isNavigationRequest() ? join(dist, "index.html") : path.startsWith("/assets/") && existsSync(join(dist, path)) ? join(dist, path) : undefined;
      if (file) return route.fulfill({ status: 200, contentType: TYPES[extname(file)] ?? "application/octet-stream", body: readFileSync(file) });
      return request.method() === "GET" ? route.continue() : route.fulfill({ status: 403, contentType: "application/json", body: '{"error":"check","message":"Nothing is written from this check."}' });
    });
    const page = await context.newPage();
    page.on("pageerror", (e) => problems.push(`the page threw: ${e.message.split("\n")[0].slice(0, 200)}`));
    page.on("crash", () => problems.push("the tab crashed"));
    // A report sent as the page goes is kept back too.
    await page.addInitScript(() => {
      const beacon = navigator.sendBeacon.bind(navigator);
      navigator.sendBeacon = (url, data) => (/report|timings/.test(String(url)) ? true : beacon(url, data));
    });
    const from = Date.now();
    page.goto(SITE + APP, { waitUntil: "commit", timeout: timeoutMs }).catch(() => {});
    let shown = false;
    while (!shown && !problems.length && Date.now() - from < timeoutMs) {
      const app = page.frames().find((f) => /\.apps\.auiusercontent\.com$/.test(new URL(f.url() || "about:blank", SITE).hostname));
      shown = !!app && !!(await within(3000, app.evaluate(() => !!document.body.innerText.trim())));
      if (!shown) await wait(100);
    }
    const ms = Date.now() - from;
    // What it draws next may still throw.
    if (shown) await wait(400);
    if (shown || problems.length) return { problems, ms };
    // Nothing thrown and nothing shown: the site itself, or the line to it?
    const reachable = await fetch(`${SITE}/api/cloud/bundles/${encodeURIComponent(APP.slice(3))}/latest`, { signal: AbortSignal.timeout(5000) }).then((r) => r.ok, () => false);
    const says = (await within(3000, page.evaluate(() => document.querySelector("#root")?.innerText.trim().replace(/\s+/g, " ").slice(0, 160) || "an empty page"))) ?? "nothing, it doesn't answer";
    // It may have thrown or crashed meanwhile.
    if (problems.length) return { problems, ms: Date.now() - from };
    if (!reachable) return { problems, unreachable: `${SITE} didn't answer, so the app's tab couldn't open (the page said: ${says})`, ms: Date.now() - from };
    return { problems: [`the app's tab didn't show in ${timeoutMs / 1000} s; the page said: ${says}`], ms: Date.now() - from };
  } finally {
    await within(5000, browser.close());
  }
}

if (import.meta.main) {
  const { problems, unreachable, ms } = await checkShellLoad(process.argv[2]).catch((e) => ({ problems: [], unreachable: e.message }));
  if (problems.length) console.error(`shell load check: the built shell doesn't open an app's tab:\n${problems.map((p) => `  ${p}`).join("\n")}`);
  else console.log(unreachable ? `shell load check: not made: ${unreachable}` : `shell load check: an app's tab opened in ${ms} ms`);
  process.exit(problems.length ? 3 : unreachable ? 1 : 0);
}
