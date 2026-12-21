#!/usr/bin/env node
// Whether alto-os.com serves this commit and loads, right after the deploy puts it live (scripts/deploy.mjs runs it
// after the dashboard's promote, and rolls back when it fails). Signed out, two pages: / (Home, the shell as a guest)
// and /explore/ (the landing page, its own build).
//   1. By fetch: / carries this commit's <meta name="alto-build"> (ALTO_DEPLOY_SHA's first 12; asked again for up to
//      BUILD_WAIT_MS while Cloudflare's edge takes the new version), and each page and every script, preloaded module
//      and stylesheet it names answers 200 with its type.
//   2. In a headless Chromium, when there is one (ALTO_VERIFY_CHROMIUM, else /usr/bin/chromium as the deploy runner's
//      image has it, else Playwright's own): each page loads, throws nothing (an uncaught error or rejection) and draws
//      something. Without one it says so, and only the fetches count.
// The whole of it stays well under 30 s; a deploy that passes spends ~2-4 s here.
//
//   node scripts/verify-live.mjs [<site>]   (ALTO_DEPLOY_SHA set; default site https://alto-os.com)
// Prints what it found, then `verify-live.mjs: {"ok":…,"problems":[…],"browser":…}`; exit 1 when a page failed.
// Problems are fixed codes with the page ("/ build-mismatch", "/explore/ page-error x2"): the deploy's error report
// carries them, never a page's own words; those are in the output above it.
import { existsSync } from "node:fs";

const SITE = (process.argv[2] ?? "https://alto-os.com").replace(/\/$/, "");
const BUILD = (process.env.ALTO_DEPLOY_SHA ?? "").slice(0, 12);
const PAGES = ["/", "/explore/"];
const BUILD_WAIT_MS = 15_000;
const started = Date.now();
const problems = [];
const problem = (page, code, detail) => {
  problems.push(`${page} ${code}`);
  console.log(`verify ${page}: ${code}${detail ? `: ${detail}` : ""}`);
};
const get = (url) => fetch(url, { headers: { "cache-control": "no-cache" }, redirect: "follow", signal: AbortSignal.timeout(8_000) });

// 1. Fetches. / first, until it is this commit's build.
const html = {};
for (const page of PAGES) {
  let res;
  let text = "";
  const until = Date.now() + (page === "/" && BUILD ? BUILD_WAIT_MS : 0);
  for (;;) {
    res = await get(SITE + page).catch((e) => ({ ok: false, status: 0, error: e }));
    text = res.ok ? await res.text() : "";
    const build = /<meta name="alto-build" content="([^"]*)"/.exec(text)?.[1];
    if (page !== "/" || !BUILD || build === BUILD || Date.now() > until) {
      if (!res.ok) problem(page, "unreachable", res.error ? String(res.error.message ?? res.error) : `HTTP ${res.status}`);
      else if (page === "/" && BUILD && build !== BUILD) problem(page, "build-mismatch", `serves ${build ?? "no alto-build"}, not ${BUILD}`);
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
await Promise.all(
  [...assets].map(async ([url, { page, type }]) => {
    const res = await get(url).catch((e) => ({ ok: false, status: 0, error: e }));
    const got = res.headers?.get("content-type") ?? "";
    if (!res.ok) problem(page, "asset-missing", `${url} answered ${res.status || res.error?.message}`);
    else if (!got.includes(type)) problem(page, "asset-type", `${url} is ${got || "untyped"}, not ${type}`);
    await res.body?.cancel?.().catch(() => {});
  }),
);
console.log(`verify: ${Object.keys(html).length} page(s) and ${assets.size} file(s) fetched in ${((Date.now() - started) / 1000).toFixed(1)}s`);

// 2. A browser, signed out (a context of its own per page).
let browser;
let chromium;
const executablePath = process.env.ALTO_VERIFY_CHROMIUM ?? (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined);
try {
  ({ chromium } = await import("playwright"));
  browser = await chromium.launch({ executablePath, timeout: 10_000 });
} catch (e) {
  console.log(`verify: no headless browser here (${String(e?.message ?? e).split("\n")[0]}): checked by fetch only.`);
}
if (browser) {
  try {
    for (const page of PAGES) {
      if (!html[page]) continue;
      const context = await browser.newContext();
      const tab = await context.newPage();
      const thrown = [];
      tab.on("pageerror", (e) => thrown.push(String(e?.message ?? e).split("\n")[0].slice(0, 200)));
      const loaded = await tab.goto(SITE + page, { waitUntil: "load", timeout: 10_000 }).then(
        () => true,
        (e) => (problem(page, "load-timeout", String(e.message).split("\n")[0]), false),
      );
      if (loaded) {
        // Drawn: the app's own element holds something (a blocked or broken entry leaves #root empty).
        const drawn = await tab.waitForFunction(() => (document.querySelector("#root")?.childElementCount ?? 0) > 0, null, { timeout: 8_000 }).then(
          () => true,
          () => false,
        );
        // What throws a moment after the first render.
        await tab.waitForTimeout(1_000);
        if (!drawn) problem(page, "blank", "#root stayed empty");
      }
      for (const t of new Set(thrown)) console.log(`verify ${page}: threw: ${t}`);
      if (thrown.length) problems.push(`${page} page-error x${thrown.length}`);
      await context.close();
    }
  } finally {
    await browser.close();
  }
}
const summary = { ok: problems.length === 0, problems, browser: !!browser, ms: Date.now() - started };
console.log(`verify-live.mjs: ${JSON.stringify(summary)}`);
process.exit(summary.ok ? 0 : 1);
