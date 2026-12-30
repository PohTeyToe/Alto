#!/usr/bin/env node
// A look at the built shell (workers/dashboard/dist) opened under its real address in a headless Chromium, and an
// app's tab opened in it, as a visitor signed out opens one. A build can pass and the page still throw as it draws (Dec
// 29: a constant read three lines above its declaration in the app's pane; every app tab was broken for two minutes).
// It fails when the page throws, the tab crashes, the shell reports an error of its own, or the app never shows. After a
// landing that changed what the shell is built from, it runs on the landed commit (check-landed-shell.mjs); no landing waits.
//
// The app shows when its own page says it drew: alto:painted, which the sandbox's script in the app's page sends at the
// page's first contentful paint. (Not alto:hello: the first one is that script's own, before any code of the app runs.)
// Text in the app's frame is no sign of it: the boot page that comes before the app is in that frame too, and says
// "Checking signature…" (till Dec 29 that counted as the app, and with service workers blocked, as they were, no app ever
// got past it). So the app's own service worker runs here, as it does for people; the shell's is kept from registering,
// as it would answer with the live site's shell. An error the boot page tells the shell (alto:error) ends the wait.
//
// Only the build's own files are local: the page and /assets/. The app, its DID document and the cloud's answers are
// the live site's, read only (every write is refused here, and the shell's own reports never leave: they are what the
// check reads). So it needs the network, and what it sees isn't the shell's alone. Whose fault a tab that doesn't open
// looks like:
//   another host's   a request of the page or the app didn't get through or was answered 5xx (the site, the bundle's
//                    host, the publisher), or the boot page says so (its error has no code, or "publisher-unavailable"),
//                    again at a second try. No failure: nothing was seen.
//   the app's        this app doesn't open and another one does, in the same shell: its release, not the shell. No
//                    failure of the shell either; the health check (infra/health) is what says an app is broken.
//   the shell's      neither opens. Only this is a failure (exit 3), and only this suggests taking a landing back.
//
//   node scripts/checks/check-shell-load.mjs [<dist>]     "shell load check: an app's tab opened …"; exit 3
//                                                       when the shell doesn't open one; anything else when it couldn't
//                                                       look or it isn't the shell (no browser, no network, another
//                                                       host, the app's release; 1 is also Node's own for a script
//                                                       that crashes), with why
//   import { checkShellLoad } from "./check-shell-load.mjs"  → { problems, unreachable, ms }
import { existsSync, readFileSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { chromium } from "playwright";

const SITE = "https://alto-os.com";
/** Apps of Alto's own that open for anyone, on a file of this device: the one looked at, and the one that says whether it is the shell when that doesn't open. */
const APP = { name: "Canvas", path: "/a/did:web:alto-os.com:apps:canvas" };
const OTHER = { name: "Markdown", path: "/a/did:web:alto-os.com:apps:markdown" };
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".br": "application/octet-stream" };
/** The page that comes before an app in its frame, and checks and installs it (workers/sandbox BOOT_PATH). */
const BOOT = "/__alto/boot.html";
/** An app's own origin. Not the one the shell keeps warm for the next app (workers/sandbox KEEP_LABEL), which is a boot page and no app. */
const APPS = /^(?!appos-keep\.).+\.apps\.auiusercontent\.com$/;
/** What the shell reports that is no error of its own. */
const NO_ERROR = new Set(["console-warn"]);

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
/** `promise`'s value, or undefined after `ms` or when it fails: a page that hangs answers nothing (as infra/health has it). */
const within = (ms, promise) => Promise.race([promise.catch(() => undefined), wait(ms)]);

/**
 * One app's tab in the built shell, in a context of its own. `shown`: its page drew. `problems`: what went wrong, when it
 * didn't or something broke. `elsewhere`: it is another host's fault (the bundle's host, the publisher), in words.
 */
async function open(browser, dist, app, timeoutMs) {
  const problems = [];
  const context = await browser.newContext({ reducedMotion: "reduce" });
  try {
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
    /** Requests that didn't get through, or that a server failed: each host once, with what happened. */
    const away = new Map();
    context.on("requestfailed", (r) => r.failure()?.errorText !== "net::ERR_ABORTED" && away.set(new URL(r.url()).host, r.failure()?.errorText ?? "no answer"));
    context.on("response", (r) => r.status() >= 500 && away.set(new URL(r.url()).host, `answered ${r.status()}`));
    const elsewhere = () => (away.size ? `${[...away].map(([host, why]) => `${host}: ${why}`).join(", ")}` : undefined);
    const page = await context.newPage();
    page.on("pageerror", (e) => problems.push(`the page threw: ${e.message.split("\n")[0].slice(0, 200)}`));
    page.on("crash", () => problems.push("the tab crashed"));
    // A report sent as the page goes is kept back too.
    await page.addInitScript(([site, apps]) => {
      if (window !== top || location.origin !== site) return;
      const beacon = navigator.sendBeacon.bind(navigator);
      navigator.sendBeacon = (url, data) => (/report|timings/.test(String(url)) ? true : beacon(url, data));
      // The shell's own worker never comes, as where a browser blocks them.
      navigator.serviceWorker.register = () => new Promise(() => {});
      // What the app's frame tells the shell: that its page drew, or the boot page's error.
      window.appSaid = {};
      addEventListener("message", (e) => {
        if (!new RegExp(apps).test(new URL(e.origin).hostname)) return;
        if (e.data?.type === "alto:painted") window.appSaid.painted = true;
        if (e.data?.type === "alto:error") window.appSaid.error = { code: e.data.code, message: String(e.data.message).slice(0, 160) };
      });
    }, [SITE, APPS.source]);
    const from = Date.now();
    page.goto(SITE + app.path, { waitUntil: "commit", timeout: timeoutMs }).catch(() => {});
    let said = {};
    while (!said.painted && !said.error && !problems.length && Date.now() - from < timeoutMs) {
      said = (await within(3000, page.evaluate(() => window.appSaid ?? {}))) ?? {};
      if (!said.painted && !said.error) await wait(100);
    }
    const ms = Date.now() - from;
    // What it draws next may still throw.
    if (said.painted) await wait(400);
    if (said.painted && !problems.length) return { shown: true, problems, ms };
    if (elsewhere()) return { shown: false, problems, elsewhere: `${app.name}'s tab didn't open, and requests failed (${elsewhere()})`, ms };
    if (problems.length) return { shown: false, problems, ms };
    if (said.error) {
      const { code, message } = said.error;
      // No code: the bundle's host couldn't be read, and only that (workers/sandbox boot.ts fail).
      if (code === undefined || code === "publisher-unavailable") return { shown: false, problems, elsewhere: `${app.name}'s ${code ? "publisher couldn't be reached" : "bundle couldn't be read from its host"} ("${message}")`, ms };
      return { shown: false, problems: [`${app.name} didn't start: its boot page says "${message}" (${code})`], ms };
    }
    // Nothing thrown and nothing drawn: the site itself, or the line to it?
    const reachable = await fetch(`${SITE}/api/cloud/bundles/${encodeURIComponent(app.path.slice(3))}/latest`, { signal: AbortSignal.timeout(5000) }).then((r) => r.ok, () => false);
    const frames = page.frames().filter((f) => APPS.test(new URL(f.url() || "about:blank", SITE).hostname));
    const boot = frames.find((f) => new URL(f.url()).pathname === BOOT);
    const says = async (frame, what) => (await within(3000, frame.evaluate((what) => (what ? document.querySelector(what) : document.body)?.innerText.trim().replace(/\s+/g, " ").slice(0, 160), what))) || "nothing";
    const seen = frames.length && !boot ? `${app.name}'s page opened and drew nothing in ${timeoutMs / 1000} s` : boot ? `${app.name} didn't start in ${timeoutMs / 1000} s: its boot page says "${await says(boot)}"` : `${app.name}'s tab didn't show in ${timeoutMs / 1000} s; the page said: ${await says(page.mainFrame(), "#root")}`;
    if (elsewhere()) return { shown: false, problems, elsewhere: `${seen}, and requests failed (${elsewhere()})`, ms: Date.now() - from };
    // It may have thrown or crashed meanwhile.
    if (problems.length) return { shown: false, problems, ms: Date.now() - from };
    if (!reachable && !frames.length) return { shown: false, problems, elsewhere: `${SITE} didn't answer, so ${app.name}'s tab couldn't open (${seen})`, ms: Date.now() - from };
    return { shown: false, problems: [seen], ms: Date.now() - from };
  } finally {
    await within(5000, context.close());
  }
}

/** Throws only when it couldn't look: nothing built, no browser. Whatever the page does or doesn't do is an answer. `unreachable`: nothing against the shell was seen, and why. */
export async function checkShellLoad(dist = "workers/dashboard/dist", { timeoutMs = 15_000 } = {}) {
  dist = resolve(dist);
  if (!existsSync(join(dist, "index.html"))) throw new Error(`${dist} has no index.html: build the shell first (pnpm dashboard:build:shell)`);
  const browser = await chromium.launch();
  try {
    let first = await open(browser, dist, APP, timeoutMs);
    // Another host may just have been slow or away for a moment.
    if (first.elsewhere) first = await open(browser, dist, APP, timeoutMs);
    if (first.shown) return { problems: [], ms: first.ms };
    if (first.elsewhere) return { problems: [], unreachable: `${first.elsewhere}, twice. That is another host's fault or the network's, not the shell's`, ms: first.ms };
    // Is it the shell, or this app?
    const other = await open(browser, dist, OTHER, timeoutMs);
    if (other.shown) return { problems: [], unreachable: `${OTHER.name} opens in this shell and ${APP.name} doesn't (${first.problems.join("; ")}). That looks like ${APP.name}'s release, not the shell: nothing to take back here`, ms: first.ms };
    return { problems: [...first.problems, ...(other.elsewhere ? [`${OTHER.name} couldn't say whether it is the shell: ${other.elsewhere}`] : other.problems)], ms: first.ms };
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
