#!/usr/bin/env node
// Whether alto-os.com serves this commit and loads, right after the deploy puts it live (scripts/deploy.mjs runs it
// after the dashboard's promote, and rolls back when it fails). Signed out, the pages in PAGES: what a stranger gets of
// the shell, and the landing page's own build (workers/dashboard/explore/), each held to the build it should be.
//   1. By fetch: / carries this commit's <meta name="alto-build"> (ALTO_DEPLOY_SHA's first 12), each page is of its
//      build, and it and every script, preloaded module and stylesheet it names answers 200 with its type. For some seconds after a promote some
//      of Cloudflare's machines still run the version before, so what one of those answers is asked again, for up to
//      SPREAD_MS: a 404 for a built file names the version that answered (Alto-Version, worker.ts), and this deploy's is
//      ALTO_VERSION_ID. The version before's still answering then is "not-everywhere-yet"; a file this version itself
//      doesn't answer with for OTHER_WAIT_MS is "asset-missing".
//   2. In a headless Chromium, when there is one (ALTO_VERIFY_CHROMIUM, else /usr/bin/chromium as the deploy runner's
//      image has it, else Playwright's own): each page loads, throws nothing (an uncaught error or rejection) and draws
//      its own content within 15 s (a page of the shell that crashes leaves the shell up, and may throw nothing here). A
//      load that fails is tried once more, fresh, and only both failing counts. A failed load
//      logs what it saw: the page's size, failed requests, console errors and a screenshot's path. A page that stops
//      answering (a hung main thread) fails at once as hung, and every browser call has its own limit (Playwright's
//      don't fire on a hung page). Without a browser it says so, and only the fetches count.
// A deploy that passes spends ~5-8 s here. Only one that lags or fails waits: SPREAD_MS for the fetches, then up to
// two loads a page of ~62 s each at their limits. All of it fits in ALTO_VERIFY_DEADLINE (a time in ms; deploy.mjs
// gives its step's deadline less a margin for the rollback; else 200 s from the start): no wait is planned past it, a
// second load that wouldn't fit isn't made, and at it the summary prints with what was found and "out-of-time", so
// a check is never cut off without one.
//
//   node scripts/verify-live.mjs [<site>]   (ALTO_DEPLOY_SHA set; default site https://alto-os.com)
// Prints what it found, then `verify-live.mjs: {"ok":…,"problems":[…],"browser":…}`; exit 1 when a page failed or the
// deadline came first.
// Problems are fixed codes with the page ("/ build-mismatch", "/privacy page-error x2"; a file's also name its path and
// status: "/ asset-missing /assets/index-….js 404"): the deploy's error report carries them, never a page's own
// words; those are in the output above it.
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SITE = (process.argv[2] ?? "https://alto-os.com").replace(/\/$/, "");
const BUILD = (process.env.ALTO_DEPLOY_SHA ?? "").slice(0, 12);
/**
 * Each page's address, by address: the element its own content is in, and the build it is of ("shell", or "landing":
 * its files are in /explore/assets/). `program`: asked for as a program does, not as a page load, which gets the landing
 * page's own whoever else has the shell there (worker.ts shellFile). `press`: then this, which draws `then`.
 */
const PAGES = {
  "/": { build: "shell", draws: ".home-dashboard" },
  "/explore": { build: "shell", draws: ".explore-page .ex-explore" },
  // The landing page's build: the text, then its Explore.
  "/privacy": { build: "landing", program: true, draws: ".ex-legal", press: 'a.hs-navbar-link[href="/explore"]', then: ".ex-explore" },
  // Where a stranger is refused: the landing page saying so, or the shell once Alto isn't for members only.
  "/settings": { draws: ".ex-empty, .shell" },
};
/** Which build a page's HTML is of, by the script it names. */
const buildOf = (html) => (/<script\b[^>]*\bsrc="\/explore\/assets\//.test(html) ? "landing" : "shell");
/** How long the version before may still answer somewhere: 15 s wasn't enough once in 135 deploys (ER-3932). */
const SPREAD_MS = 60_000;
/** The dashboard version this deploy put live. */
const VERSION = process.env.ALTO_VERSION_ID;
const started = Date.now();
const SPREAD_UNTIL = started + SPREAD_MS;
const problems = [];
const DEADLINE = Number(process.env.ALTO_VERIFY_DEADLINE) || started + 200_000;
/** The page being checked, for a problem found at the deadline. */
let current;
let browser;
const report = () => {
  const summary = { ok: problems.length === 0, problems, browser: !!browser, ms: Date.now() - started };
  console.log(`verify-live.mjs: ${JSON.stringify(summary)}`);
  process.exit(summary.ok ? 0 : 1);
};
// At the deadline, whatever is still waiting: the summary, failing.
setTimeout(() => {
  console.log(`verify ${current ?? ""}: out of time (the deploy's step ends soon)`);
  problems.push(`${current ?? "verify"} out-of-time`);
  report();
}, Math.max(0, DEADLINE - Date.now()));
const problem = (page, code, detail) => {
  problems.push(`${page} ${code}`);
  console.log(`verify ${page}: ${code}${detail ? `: ${detail}` : ""}`);
};
const get = (url) => fetch(url, { headers: { "cache-control": "no-cache" }, redirect: "follow", signal: AbortSignal.timeout(8_000) });

// 1. Fetches. / first, until it is this commit's build; each until it answers and is of its build: one failed answer is no broken page.
const html = {};
for (const [page, { build: expected }] of Object.entries(PAGES)) {
  let res;
  let text = "";
  const until = Math.min(SPREAD_UNTIL, DEADLINE - 5_000);
  for (;;) {
    res = await get(SITE + page).catch((e) => ({ ok: false, status: 0, error: e }));
    text = res.ok ? await res.text() : "";
    const build = /<meta name="alto-build" content="([^"]*)"/.exec(text)?.[1];
    const ofAnother = res.ok && expected && buildOf(text) !== expected;
    if ((res.ok && !ofAnother && (page !== "/" || !BUILD || build === BUILD)) || Date.now() > until) {
      if (!res.ok) problem(page, "unreachable", res.error ? String(res.error.message ?? res.error) : `HTTP ${res.status}`);
      else if (page === "/" && BUILD && build !== BUILD) problem(page, build ? "not-everywhere-yet" : "build-mismatch", `serves ${build ?? "no alto-build"}, not ${BUILD}, after ${SPREAD_MS / 1000} s`);
      else if (ofAnother) problem(page, "wrong-build", `serves the ${buildOf(text)}'s page, not the ${expected}'s`);
      break;
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  if (res.ok) html[page] = text;
}
const assets = new Map();
for (const [page, text] of Object.entries(html)) {
  const refs = [
    ...[...text.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map((m) => [m[1], "javascript"]),
    ...[...text.matchAll(/<link\b[^>]*\brel="(?:modulepreload|stylesheet)"[^>]*>/g)].map((m) => [/\bhref="([^"]+)"/.exec(m[0])?.[1], /rel="stylesheet"/.test(m[0]) ? "css" : "javascript"]),
  ].filter(([href]) => href);
  if (!refs.some(([, type]) => type === "javascript")) problem(page, "no-script", "the page names no script");
  for (const [href, type] of refs) assets.set(new URL(href, SITE + page).href, { page, type });
}
/** A 404 for a built file by another version than this deploy's (one from before Alto-Version names none). */
const byAnother = (status, version) => status === 404 && !!VERSION && version !== VERSION;
// Its path and answer go in the problem, so a real miss says which file. Anything but another version's 404 (this
// version's, a 5xx, no answer) is asked again for OTHER_WAIT_MS.
const OTHER_WAIT_MS = 15_000;
await Promise.all(
  [...assets].map(async ([url, { page, type }]) => {
    const first = Date.now();
    let pause = 250;
    let tries = 0;
    for (;;) {
      tries++;
      const res = await get(url).catch((e) => ({ ok: false, status: 0, error: e }));
      const got = res.headers?.get("content-type") ?? "";
      await res.body?.cancel?.().catch(() => {});
      const fault = !res.ok ? ["asset-missing", res.status || "unreachable"] : !got.includes(type) ? ["asset-type", got || "untyped"] : undefined;
      if (!fault) {
        if (tries > 1) console.log(`verify ${page}: ${url} answered after ${tries} tries, ${((Date.now() - first) / 1000).toFixed(1)} s`);
        return;
      }
      const version = res.headers?.get("alto-version");
      const lags = byAnother(res.status, version);
      if (lags) fault[0] = "not-everywhere-yet";
      if (Date.now() + pause > Math.min(lags ? SPREAD_UNTIL : first + OTHER_WAIT_MS, DEADLINE - 5_000)) {
        const path = new URL(url).pathname;
        problems.push(`${page} ${fault[0]} ${path} ${fault[1]}`);
        console.log(`verify ${page}: ${fault[0]}: ${url} answered ${res.status || res.error?.message} (${got || "no type"}${version ? `, version ${version}` : ""}) after ${tries} tries`);
        return;
      }
      await new Promise((r) => setTimeout(r, pause));
      pause = Math.min(pause * 2, 4_000);
    }
  }),
);
console.log(`verify: ${Object.keys(html).length} page(s) and ${assets.size} file(s) fetched in ${((Date.now() - started) / 1000).toFixed(1)}s`);

// 2. A browser, signed out (a context of its own per page).
let chromium;
const executablePath = process.env.ALTO_VERIFY_CHROMIUM ?? (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined);
try {
  ({ chromium } = await import("playwright"));
  browser = await chromium.launch({ executablePath, timeout: 10_000 });
} catch (e) {
  console.log(`verify: no headless browser here (${String(e?.message ?? e).split("\n")[0]}): checked by fetch only.`);
}
/** `promise`'s value, or `fallback` after `ms`: a page whose main thread hangs answers no Playwright call, timeouts included. */
const within = (ms, promise, fallback) => Promise.race([promise.catch((e) => fallback ?? Promise.reject(e)), new Promise((r) => setTimeout(() => r(fallback), ms))]);
const STUCK = Symbol("stuck");

/**
 * One signed-out load of `page` in a fresh context: whether it drew (what PAGES says, within DRAW_MS each), what it
 * threw, and whether it stopped answering (hung); with what it saw for the log when it didn't draw or threw.
 */
const DRAW_MS = 15_000;
async function loadOnce(page, attempt) {
  const { program, draws, press, then } = PAGES[page];
  const context = await within(3_000, browser.newContext(), STUCK);
  if (context === STUCK) return { loaded: false, drawn: false, thrown: [], hung: true };
  const say = (words) => console.log(`verify ${page} (load ${attempt}): ${words}`);
  // What it meets is in this log: the shell's own error report would count the check as a visitor.
  await context.route("**/api/guest-error-reports", (route) => route.fulfill({ status: 202 }));
  if (program)
    await context.route(SITE + page, async (route) => {
      const asked = await route.fetch({ headers: { ...route.request().headers(), "sec-fetch-mode": "cors", "sec-fetch-dest": "empty" } }).catch(() => undefined);
      await (asked ? route.fulfill({ response: asked }) : route.abort());
    });
  const thrown = [];
  const consoleErrors = [];
  const bad = [];
  /** Built files another version's machine answered 404: the page loads itself again then (entry-retry.ts). */
  let lagged = 0;
  try {
    const tab = await within(3_000, context.newPage(), STUCK);
    if (tab === STUCK) return { loaded: false, drawn: false, thrown, hung: true };
    tab.on("pageerror", (e) => thrown.push(String(e?.message ?? e).split("\n")[0].slice(0, 200)));
    tab.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text().split("\n")[0].slice(0, 200)));
    tab.on("requestfailed", (r) => bad.push(`${r.url()} ${r.failure()?.errorText ?? "failed"}`));
    tab.on("response", (r) => {
      if (r.status() < 400) return;
      const version = r.headers()["alto-version"];
      bad.push(`${r.url()} ${r.status()}${version ? ` (version ${version})` : ""}`);
      if (/\/assets\//.test(new URL(r.url()).pathname) && byAnother(r.status(), version)) lagged++;
    });
    // Its own error when goto failed (a DNS or TLS error, say, in milliseconds); 15 s only when the time ran out.
    const went = await within(
      16_000,
      tab.goto(SITE + page, { waitUntil: "load", timeout: 15_000 }).then(
        () => "loaded",
        (e) => String(e?.message ?? e).split("\n")[0],
      ),
      "didn't load in 15 s",
    );
    const loaded = went === "loaded";
    if (!loaded) say(went);
    // Drawn: the page's own content is there (a blocked or broken entry leaves #root empty). A cold isolate or a
    // file still reaching the edge can hold the first paint back for seconds, so it has DRAW_MS.
    const draw = (selector) => within(DRAW_MS + 1_000, tab.waitForFunction((s) => !!document.querySelector(s), selector, { timeout: DRAW_MS, polling: 200 }).then(() => true), false);
    let drawn = loaded && (await draw(draws));
    if (drawn && press) drawn = (await within(4_000, tab.click(press, { timeout: 3_000 }).then(() => true), false)) && (await draw(then));
    // What throws a moment after the first render.
    if (drawn) await new Promise((r) => setTimeout(r, 1_000));
    let hung = false;
    if (!drawn || thrown.length) {
      const seen = await within(
        2_000,
        tab
          .evaluate(() => ({ state: document.readyState, elements: document.querySelectorAll("*").length, root: document.querySelector("#root")?.innerHTML.length ?? -1, build: document.querySelector('meta[name="alto-build"]')?.content }))
          .catch((e) => ({ error: String(e?.message ?? e).split("\n")[0] })),
        STUCK,
      );
      // Hung: a page that loaded and then didn't answer in 2 s. One that never loaded is that, not hung.
      hung = loaded && seen === STUCK;
      const shot = join(tmpdir(), `verify-live-${(process.env.ALTO_DEPLOY_SHA ?? "page").slice(0, 8)}-${page.replace(/\W+/g, "") || "home"}-${attempt}.png`);
      const shotTaken = !hung && (await within(3_000, tab.screenshot({ path: shot, timeout: 3_000 }).then(() => true), false));
      say(`${drawn ? "drew" : "nothing drawn"}; ${hung ? "the page stopped answering (its main thread is busy)" : `saw ${seen === STUCK ? "nothing (no answer in 2 s)" : JSON.stringify(seen)}`}; ${shotTaken ? `screenshot ${shot}` : "no screenshot"}`);
      for (const t of new Set(thrown)) say(`threw: ${t}`);
      for (const c of new Set(consoleErrors)) say(`console: ${c}`);
      for (const b of new Set(bad)) say(`request: ${b}`);
    }
    else if (lagged) say(`drew, though ${lagged} request(s) for built files met a machine on another version`);
    return { loaded, drawn, thrown, hung, lagged };
  } finally {
    await within(2_000, context.close(), undefined);
  }
}

// The whole check ends at DEADLINE (the timer above prints the summary then); within it each browser call has its
// own limit, and a cut at the deadline is "out-of-time", never "hung". A browser that breaks fails the page it was
// loading.
if (browser) {
  try {
    for (const page of Object.keys(PAGES)) {
      if (!html[page]) continue;
      current = page;
      // A load that didn't draw or threw is tried once more, fresh: only both failing counts (a healthy build was
      // rolled back once for a first load that drew nothing in 8 s, 1495eb4c). A page that stopped answering isn't the
      // edge lagging: no second load.
      let r = await loadOnce(page, 1);
      // A second load only when its ~62 s at the limits fit before the deadline.
      if (!r.hung && (!r.drawn || r.thrown.length) && DEADLINE - Date.now() > 66_000) r = await loadOnce(page, 2);
      if (r.hung) problems.push(`${page} hung`);
      else if (!r.loaded) problems.push(`${page} load-failed`);
      else if (!r.drawn) problems.push(`${page} ${r.lagged ? "blank not-everywhere-yet" : "blank"}`);
      if (r.thrown.length) problems.push(`${page} page-error x${r.thrown.length}`);
    }
  } catch (e) {
    console.log(`verify ${current}: the browser broke: ${String(e?.message ?? e).split("\n")[0]}`);
    problems.push(`${current} browser-error`);
  }
  await within(5_000, browser.close(), undefined);
}
report();
