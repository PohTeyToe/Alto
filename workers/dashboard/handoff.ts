// Signing in an installed app with the browser's sign-in. Safari's installed apps (on iPhone and iPad, Home Screen web
// apps; on a Mac, Dock web apps) each keep cookies of their own, apart from Safari's, so a sign-in inside one finds no
// Google or accounts session and asks for the password again. Chrome's installed apps share the browser's cookies and
// sign in as a tab does, on Android too (WebAPKs and Trusted Web Activities use Chrome's profile), as do other Android
// browsers' (Samsung Internet, Firefox). (The Storage Access API is no way across: it lets a third-party frame ask for
// its own cookies within one browser's jar, and an installed app's jar is another jar.)
//
// So the app hands its sign-in to Safari (src/lib/sign-in.ts sends such an app to /api/auth/handoff/start):
// 1. The app (/start): aui-auth's own login runs as for a tab, so the sign-in's flow cookie (its PKCE verifier and
//    nonce) is in the app's jar; the hand-off is written down under the flow's OAuth state, with a six-digit code,
//    and the app waits at /api/auth/handoff: step one, copy the code; step two, open Safari (x-safari-https:, which
//    leaves the app for Safari itself); step three, come back (src/lib/sign-in.ts checkHandoff asks /status as the
//    page comes back, every two seconds while shown, and on Check now: explore/handoff.ts).
// 2. Safari (/open): the person types or pastes the code. Safari never shows it: what the link's page shows, whoever
//    sent the link chose. The right code confirms the hand-off and sets a cookie naming the state in Safari's jar, and
//    Safari goes to accounts, where its session (Google's included) signs in with a tap or none. Five wrong codes end
//    the hand-off.
// 3. accounts' answer comes back to Safari's /api/auth/callback with the state; carrying the confirmation's cookie,
//    it is kept for the app (once) instead of signing Safari in, and Safari says to go back to the app.
// 4. The app takes the answer (once, which ends the hand-off) at /api/auth/handoff and runs aui-auth's callback with
//    it in the app's jar, where the flow cookie is: the code is exchanged with its PKCE verifier, and the app is
//    signed in. iOS often starts a Home Screen app over at its start page when it comes back, so the waiting page may
//    be gone: the hand-off is the app's cookie's, and any page of the shell or the landing page that sees its marker
//    (src/lib/sign-in.ts resumeHandoff) finishes it.
//
// accounts' code is worth nothing without the app's flow cookie, and accounts takes it once. A hand-off lasts ten
// minutes, as the flow cookie does. Only a browser whose person typed the app's code at /open lends it its sign-in:
// accounts' answer in any other browser, or for any other state, goes to aui-auth as ever. So someone who sends a
// person their own /open link gets nothing unless the person also types the code from the sender's screen, as with a
// device login's code; the page says to close it if they didn't just tap Sign in in the Alto app.
//
// Each step is logged ({src: "alto", event: "handoff", step, h}, h a hash of the state, never the state itself), so a
// hand-off that stops shows where.
import { requestOrigin, sanitizeReturnPath } from "aui-auth";
import { cookieOf } from "../cloud/oauth-signin";
import { EXPLORE, page } from "./members-only";

export const HANDOFF = "/api/auth/handoff";
/** The waiting page's one script (script-src 'self'), built with the landing page from explore/handoff.ts. */
export const HANDOFF_SCRIPT = `${EXPLORE}handoff.js`;
const CALLBACK = "/api/auth/callback";
/** aui-auth's state: 16 random bytes, base64url. */
const STATE = /^[A-Za-z0-9_-]{16,64}$/;
const COOKIE_SECONDS = 600;
/** The app's code: six digits, typed or pasted in Safari. */
const PIN = /^\d{6}$/;

/** The record of hand-offs (workers/cloud/renewals.ts, through the cloud's ShellEntry). */
export type HandoffStore = {
  start(id: string, value: string, pin: string): Promise<void>;
  read(id: string): Promise<{ value: string; pin: string; done: boolean } | null>;
  /** Whether `pin` is the app's code: a wrong one counts against the hand-off's tries; null when it has ended. */
  confirm(id: string, pin: string): Promise<{ ok: true } | { ok: false; left: number } | null>;
  finish(id: string, result: string): Promise<boolean>;
  take(id: string): Promise<string | null>;
};

export type HandoffDeps = {
  store: HandoffStore;
  /** aui-auth's own routes (/api/auth/login, /api/auth/callback), as worker.ts answers them. */
  auth(request: Request): Promise<Response | null>;
};

/** What a hand-off was started with: accounts' page for the flow, and where the app goes after. */
type Started = { authorize: string; back: string };

/**
 * The app's cookies (`wait`: which hand-off it waits on; `pending`: that one waits, for the page's scripts, naming
 * none) and Safari's (`ok`: which one its person confirmed).
 */
type Kind = "wait" | "pending" | "ok";
function cookieName(request: Request, kind: Kind): string {
  return new URL(requestOrigin(request)).protocol === "https:" ? `__Host-alto.handoff.${kind}` : `alto.handoff.${kind}`;
}
function setCookie(request: Request, kind: Kind, value: string, seconds: number): string {
  const secure = cookieName(request, kind).startsWith("__Host-");
  return `${cookieName(request, kind)}=${value}; Path=/;${kind === "pending" ? "" : " HttpOnly;"} SameSite=Lax; Max-Age=${seconds}${secure ? "; Secure" : ""}`;
}
const cookie = (request: Request, kind: Kind) => cookieOf(request.headers.get("cookie"), cookieName(request, kind));
const appCookies = (request: Request, id: string, seconds: number) => [setCookie(request, "wait", id, seconds), setCookie(request, "pending", seconds ? "1" : "", seconds)];

async function log(step: string, id: string | null | undefined, more: Record<string, string | number | boolean> = {}) {
  const h = id ? [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(id)))].slice(0, 4).map((b) => b.toString(16).padStart(2, "0")).join("") : null;
  console.log(JSON.stringify({ src: "alto", event: "handoff", step, h, ...more }));
}

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const PIN_STYLE = "margin: 4px 0; color: var(--ink); font: 600 28px/36px ui-monospace, SFMono-Regular, Menlo, monospace; letter-spacing: 0.2em";
const STEP = "display: flex; flex-direction: column; align-items: center; gap: 8px; margin-top: 8px";
const SMALL = "font-size: 12px; line-height: 16px; overflow-wrap: anywhere";

function noStore(res: Response, ...cookies: string[]): Response {
  res.headers.set("Cache-Control", "no-store");
  for (const c of cookies) res.headers.append("Set-Cookie", c);
  return res;
}

function ended(): Response {
  return noStore(page(410, `<p>This sign-in has ended. Start it again in the Alto app.</p>`));
}

async function started(store: HandoffStore, id: string | null | undefined): Promise<(Started & { pin: string; done: boolean }) | null> {
  if (!id || !STATE.test(id)) return null;
  const r = await store.read(id);
  return r ? { ...(JSON.parse(r.value) as Started), pin: r.pin, done: r.done } : null;
}

/** Safari's page: asks for the app's code, and never shows it. */
function askPin(id: string, status: number, wrong?: number): Response {
  const again = wrong === undefined ? "" : `<p>That isn't the code the Alto app shows. ${wrong === 1 ? "One more try." : `${wrong} more tries.`}</p>\n`;
  return noStore(
    page(
      status,
      `<p>Sign in to the Alto app on this device: paste or type the code the Alto app shows.</p>
${again}<form method="post" action="${HANDOFF}/open?h=${id}" style="display: flex; flex-direction: column; align-items: center; gap: 12px">
<input name="pin" inputmode="numeric" autocomplete="one-time-code" required autofocus aria-label="Code" style="width: 10ch; height: 44px; border: 0; border-radius: 10px; box-shadow: inset 0 0 0 1px var(--line); background: none; text-align: center; ${PIN_STYLE}">
<nav><button>Continue</button></nav>
</form>
<p>If you didn't just tap Sign in in the Alto app, close this page.</p>`,
    ),
  );
}

/** The app's page: copy the code, open Safari, come back. */
function waiting(request: Request, id: string, h: Started & { pin: string }): Response {
  const open = new URL(`${HANDOFF}/open?h=${id}`, requestOrigin(request)).href;
  const here = `/api/auth/login?${new URLSearchParams({ return: h.back })}`;
  return noStore(
    page(
      200,
      `<p>Sign in with Safari, where you're already signed in to Google.</p>
<section style="${STEP}"><p>1. Copy this code.</p>
<p id="pin" style="${PIN_STYLE}">${h.pin}</p>
<nav><button type="button" id="copy">Copy</button></nav></section>
<section style="${STEP}"><p>2. Open Safari, paste the code and sign in.</p>
<nav><a href="x-safari-${escape(open)}">Open Safari</a></nav>
<p style="${SMALL}">If Safari doesn't open, open this link there: ${escape(open)}</p></section>
<section style="${STEP}"><p>3. Come back here: Alto signs in by itself.</p>
<nav><button type="button" id="check">Check now</button></nav>
<p id="status" role="status" style="${SMALL}"></p></section>
<nav style="margin-top: 16px"><a href="${escape(here)}">Sign in here instead</a></nav>
<script type="module" src="${HANDOFF_SCRIPT}"></script>`,
    ),
  );
}

/** /api/auth/handoff/* and a confirmed browser's /api/auth/callback; null for the rest of /api/auth. */
export async function handoffRoute(request: Request, deps: HandoffDeps): Promise<Response | null> {
  const url = new URL(request.url);
  const method = request.method.toUpperCase();

  if (url.pathname === `${HANDOFF}/start`) {
    if (method !== "GET") return Response.json({ error: "method_not_allowed" }, { status: 405 });
    const back = sanitizeReturnPath(url.searchParams.get("return"));
    const login = await deps.auth(new Request(new URL(`/api/auth/login?${new URLSearchParams({ return: back })}`, url), { headers: request.headers }));
    const authorize = URL.parse(login?.headers.get("location") ?? "");
    const state = authorize?.searchParams.get("state");
    // Not a way to accounts (an origin accounts didn't take: aui-auth's error page): its own answer.
    if (!login || login.status !== 302 || !authorize || !state || !STATE.test(state)) {
      await log("start-no-login", null, { status: login?.status ?? 0 });
      return login;
    }
    const pin = String(crypto.getRandomValues(new Uint32Array(1))[0]! % 1_000_000).padStart(6, "0");
    try {
      await deps.store.start(state, JSON.stringify({ authorize: authorize.href, back } satisfies Started), pin);
    } catch {
      // No record to hand off through (a cloud a deploy behind): signs in here, as before.
      await log("start-no-store", state);
      return login;
    }
    await log("start", state);
    const res = new Response(null, { status: 302, headers: { Location: HANDOFF } });
    for (const c of login.headers.getSetCookie()) res.headers.append("Set-Cookie", c);
    return noStore(res, ...appCookies(request, state, COOKIE_SECONDS));
  }

  // The app's: its own hand-off, by its cookie.
  if (url.pathname === HANDOFF || url.pathname === `${HANDOFF}/status`) {
    if (method !== "GET") return Response.json({ error: "method_not_allowed" }, { status: 405 });
    const status = url.pathname.endsWith("/status");
    const id = cookie(request, "wait");
    const h = await started(deps.store, id);
    if (!h) {
      await log(status ? "status-ended" : "page-ended", id, { cookie: !!id });
      const clear = appCookies(request, "", 0);
      return status ? noStore(Response.json({ state: "ended" }), ...clear) : noStore(ended(), ...clear);
    }
    if (status) {
      if (h.done) await log("status-ready", id);
      return noStore(Response.json({ state: h.done ? "ready" : "waiting" }));
    }
    if (h.done) {
      const answer = await deps.store.take(id!);
      if (answer) {
        const res = await deps.auth(new Request(new URL(`${CALLBACK}?${answer}`, url), { headers: request.headers }));
        const to = URL.parse(res?.headers.get("location") ?? "", url);
        // aui-auth's callback: to the return path when signed in, else to its error page with a fixed code.
        await log("finish", id, { status: res?.status ?? 0, error: to?.searchParams.get("error") ?? "", flowCookie: (request.headers.get("cookie") ?? "").includes(`flow.${id}=`) });
        if (res) return noStore(new Response(res.body, res), ...appCookies(request, "", 0));
      }
      await log("finish-taken", id);
    }
    return waiting(request, id!, h);
  }

  if (url.pathname === `${HANDOFF}/open`) {
    const id = url.searchParams.get("h");
    const h = await started(deps.store, id);
    if (!h || h.done) {
      await log("open-ended", id, { found: !!h });
      return ended();
    }
    if (method === "GET") {
      await log("open", id);
      return askPin(id!, 200);
    }
    if (method !== "POST") return Response.json({ error: "method_not_allowed" }, { status: 405 });
    // Only this page's own form confirms: another site can't post it for the person.
    if (request.headers.get("origin") !== requestOrigin(request)) {
      await log("confirm-cross-origin", id);
      return Response.json({ error: "cross_origin" }, { status: 403 });
    }
    // A pasted code may come with spaces or a line break.
    const typed = (new URLSearchParams(await request.text()).get("pin") ?? "").replace(/\D/g, "");
    let check: Awaited<ReturnType<HandoffStore["confirm"]>>;
    try {
      check = await deps.store.confirm(id!, PIN.test(typed) ? typed : "");
    } catch {
      check = null; // A cloud a deploy behind: no confirming.
    }
    await log(check?.ok ? "confirm" : check ? "confirm-wrong" : "confirm-ended", id, check && !check.ok ? { left: check.left } : {});
    if (!check) return ended();
    if (!check.ok) return check.left > 0 ? askPin(id!, 400, check.left) : ended();
    return noStore(new Response(null, { status: 303, headers: { Location: h.authorize } }), setCookie(request, "ok", id!, COOKIE_SECONDS));
  }

  if (url.pathname === CALLBACK && method === "GET") {
    const state = url.searchParams.get("state");
    const ok = cookie(request, "ok");
    if (!ok) return null;
    if (ok !== state) {
      await log("callback-other-state", ok);
      return null;
    }
    const kept = await deps.store.finish(state, url.search.slice(1));
    await log(kept ? "callback-kept" : "callback-not-kept", state, { error: url.searchParams.get("error") ?? "" });
    const clear = setCookie(request, "ok", "", 0);
    if (!kept) return noStore(ended(), clear);
    return noStore(page(200, `<p>Done. Go back to the Alto app: it signs in there.</p>`), clear);
  }
  return null;
}
