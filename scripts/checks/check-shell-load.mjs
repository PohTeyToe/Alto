#!/usr/bin/env node
// A look at the built shell (workers/dashboard/dist) opened under its real address in a headless Chromium, and an
// app's tab opened in it, as a visitor signed out opens one. A build can pass and the page still throw as it draws (Dec
// 29: a constant read three lines above its declaration in the app's pane; every app tab was broken for two minutes).
// After a landing that changed what the shell is built from, it runs on the landed commit (check-landed-shell.mjs); no
// landing waits.
//
// The app shows when its own page has something to see, words or a picture (infra/health/browser.mjs `drew`), looked for
// once the sandbox's script in that page says it painted (alto:painted). Neither alto:painted nor alto:hello alone is the
// app: that script sends both for a page whose own scripts never ran. The browser is one people have: Playwright's own
// would give an app's frame storage nobody's browser gives it (`asPeopleHaveIt`, there too).
// Text in the app's frame before that is no sign of it: the boot page that comes before the app is in that frame too, and says
// "Checking signature…" (till Dec 29 that counted as the app, and with service workers blocked, as they were, no app ever
// got past it). So the app's own service worker runs here, as it does for people; the shell's is kept from registering,
// as it would answer with the live site's shell. An error the boot page tells the shell (alto:error) ends the wait.
//
// Only the build's own files are local: the page and /assets/. The app, its DID document and the cloud's answers are
// the live site's, read only (every write is refused here, and the shell's own reports never leave: they are what the
// check reads). So it needs the network, and what it sees isn't the shell's alone. One rule decides, the cautious one,
// since a wrong "take it back" costs more than an unclear answer: it is the shell's fault only when nothing outside the
// shell failed. Every answer, by its exit code:
//   0   an app's tab opened.
//   3   the shell's fault, and only this suggests taking a landing back: every request got through, and the shell's page
//       threw, the tab crashed, the shell reported an error of its own, or neither this app nor another one opened.
//   4   not clear, nothing suggested: the tab didn't open (or the shell threw), and a request hadn't got a whole answer
//       below 500 by the end of the look, again at a second try: refused, answered 5xx, or still waiting for its answer
//       or the rest of it. It says which hosts, and what else it saw.
//   5   the app's own release: every request got through, this app doesn't open and another one does, in the same shell.
//       The health check (infra/health) is what says an app is broken.
//   1   it couldn't look at all (nothing built, no browser; also Node's own for a script that crashes).
//
//   node scripts/checks/check-shell-load.mjs [<dist>]     "shell load check: an app's tab opened …", or why not
//   import { checkShellLoad } from "./check-shell-load.mjs"  → { problems, network, release, ms }
import { existsSync, readFileSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { chromium } from "playwright";
import { asPeopleHaveIt, drew } from "../../infra/health/browser.mjs";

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
 * One app's tab in the built shell, in a context of its own. `shown`: its page drew, and nothing broke. `shell`: what
 * the shell itself did wrong. `problems`: what went wrong with the app. `away`: the hosts with a request that hadn't
 * got a whole answer below 500 by the end of the look, when it didn't show.
 */
async function open(browser, dist, app, timeoutMs) {
  const shell = [];
  const problems = [];
  /** Every request without a whole answer below 500 yet, with why: none while it still waits. Only what leaves it is fine, so no way of failing is missed. */
  const open = new Map();
  const context = await browser.newContext({ reducedMotion: "reduce" });
  try {
    await context.route(`${SITE}/**`, (route) => {
      const request = route.request();
      const path = decodeURIComponent(new URL(request.url()).pathname);
      if (/^\/api\/.*(report|timings)/.test(path)) {
        try {
          for (const r of JSON.parse(request.postData() ?? "{}").reports ?? []) if (/error/.test(path) && !NO_ERROR.has(r.code)) shell.push(`the shell reported an error of its own: ${r.code}${r.message ? ` (${String(r.message).slice(0, 120)})` : ""}`);
        } catch {}
        return route.fulfill({ status: 204 });
      }
      const file = request.isNavigationRequest() ? join(dist, "index.html") : path.startsWith("/assets/") && existsSync(join(dist, path)) ? join(dist, path) : undefined;
      if (file) return route.fulfill({ status: 200, contentType: TYPES[extname(file)] ?? "application/octet-stream", body: readFileSync(file) });
      return request.method() === "GET" ? route.continue() : route.fulfill({ status: 403, contentType: "application/json", body: '{"error":"check","message":"Nothing is written from this check."}' });
    });
    const answered = async (r, failed) => {
      const status = (await r.response().catch(() => null))?.status();
      // The page gives up some requests itself once it has their answer (the start of a bundle): that is its own doing.
      if (status < 500 && (!failed || failed === "net::ERR_ABORTED")) open.delete(r);
      else open.set(r, status >= 500 ? `answered ${status}` : (failed ?? "no answer"));
    };
    context.on("request", (r) => open.set(r, undefined));
    context.on("requestfinished", (r) => answered(r));
    context.on("requestfailed", (r) => answered(r, r.failure()?.errorText ?? "no answer"));
    // What throws, and where: the shell's own page, or the app's.
    await context.exposeBinding("checkThrew", ({ frame }, message) => (frame.parentFrame() ? problems : shell).push(`${frame.parentFrame() ? `${app.name}'s page` : "the shell"} threw: ${String(message).split("\n")[0].slice(0, 200)}`));
    await context.addInitScript(() => {
      addEventListener("error", (e) => e.error !== undefined && window.checkThrew(e.message));
      addEventListener("unhandledrejection", (e) => window.checkThrew(e.reason?.message ?? String(e.reason)));
    });
    const page = await context.newPage();
    page.on("crash", () => shell.push("the tab crashed"));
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
        if (e.data?.type === "alto:error") window.appSaid.error = `"${String(e.data.message).slice(0, 160)}" (${e.data.code ?? "no code"})`;
      });
    }, [SITE, APPS.source]);
    const from = Date.now();
    page.goto(SITE + app.path, { waitUntil: "commit", timeout: timeoutMs }).catch(() => {});
    /** The app's own page, once the boot page has made way for it. */
    const own = () => page.frames().find((f) => APPS.test(new URL(f.url() || "about:blank", SITE).hostname) && new URL(f.url()).pathname !== BOOT);
    let said = {};
    let drawn = false;
    while (!drawn && !said.error && !shell.length && !problems.length && Date.now() - from < timeoutMs) {
      said = (await within(3000, page.evaluate(() => window.appSaid ?? {}))) ?? {};
      drawn = !!said.painted && !!(await within(3000, own()?.evaluate(drew) ?? Promise.resolve(false)));
      if (!drawn && !said.error) await wait(100);
    }
    const ms = Date.now() - from;
    // What it draws next may still throw.
    if (drawn) await wait(400);
    if (drawn && !shell.length && !problems.length) return { shown: true, shell, problems, ms };
    // It didn't open: what is still on its way gets the rest of the time to arrive, before anybody is blamed.
    while ([...open.values()].includes(undefined) && Date.now() - from < timeoutMs) await wait(100);
    if (!drawn && !shell.length && !problems.length) {
      const opened = !!own();
      const root = async () => (await within(3000, page.evaluate(() => document.querySelector("#root")?.innerText.trim().replace(/\s+/g, " ").slice(0, 160)))) || "nothing";
      problems.push(said.error ? `${app.name} didn't start: its boot page says ${said.error}` : opened ? `${app.name}'s page opened and drew nothing in ${timeoutMs / 1000} s` : `${app.name}'s tab didn't show in ${timeoutMs / 1000} s; the page said: ${await root()}`);
    }
    const away = new Map([...open].map(([r, why]) => [new URL(r.url()).host, why ?? `no whole answer in ${timeoutMs / 1000} s`]));
    return { shown: false, shell, problems, away: [...away].map(([host, why]) => `${host}: ${why}`).join(", ") || undefined, ms };
  } finally {
    await within(5000, context.close());
  }
}

/**
 * Throws only when it couldn't look: nothing built, no browser. Whatever the page does or doesn't do is an answer.
 * `problems`: the shell's own faults. `network`: something outside the shell failed, so nothing is said against it: what
 * failed and what was seen. `release`: the shell opens an app, and this app doesn't: why.
 */
export async function checkShellLoad(dist = "workers/dashboard/dist", { timeoutMs = 15_000 } = {}) {
  dist = resolve(dist);
  if (!existsSync(join(dist, "index.html"))) throw new Error(`${dist} has no index.html: build the shell first (pnpm dashboard:build:shell)`);
  const browser = await chromium.launch(await asPeopleHaveIt(chromium));
  const unclear = (look) => ({ problems: [], network: `${[...look.shell, ...look.problems].join("; ")}. Requests outside the shell failed (${look.away}), so this says nothing against the shell`, ms: look.ms });
  try {
    let first = await open(browser, dist, APP, timeoutMs);
    // A host may just have been slow or away for a moment.
    if (first.away) first = await open(browser, dist, APP, timeoutMs);
    if (first.shown) return { problems: [], ms: first.ms };
    if (first.away) return unclear(first);
    if (first.shell.length) return { problems: first.shell, ms: first.ms };
    // Is it the shell, or this app?
    const other = await open(browser, dist, OTHER, timeoutMs);
    if (other.shown) return { problems: [], release: `${OTHER.name} opens in this shell and ${APP.name} doesn't (${first.problems.join("; ")}). That looks like ${APP.name}'s release, not the shell: nothing to take back here`, ms: first.ms };
    if (other.away) return unclear({ ...other, problems: [...first.problems, ...other.problems] });
    return { problems: [...first.problems, ...other.shell, ...other.problems], ms: first.ms };
  } finally {
    await within(5000, browser.close());
  }
}

if (import.meta.main) {
  const { problems = [], network, release, blind, ms } = await checkShellLoad(process.argv[2]).catch((e) => ({ blind: e.message }));
  if (problems.length) console.error(`shell load check: the built shell doesn't open an app's tab:\n${problems.map((p) => `  ${p}`).join("\n")}`);
  else if (blind ?? network) console.error(`shell load check: not made: ${blind ?? network}`);
  else if (release) console.error(`shell load check: the shell opens an app's tab. ${release}`);
  else console.log(`shell load check: an app's tab opened in ${ms} ms`);
  process.exit(problems.length ? 3 : blind ? 1 : network ? 4 : release ? 5 : 0);
}
