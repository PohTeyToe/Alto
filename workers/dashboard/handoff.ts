// Signing in an installed app with the browser's sign-in. Safari's installed apps (on iPhone and iPad, Home Screen web
// apps; on a Mac, Dock web apps) each keep cookies of their own, apart from Safari's, so a sign-in inside one finds no
// Google or accounts session and asks for the password again. Chrome's installed apps share the browser's cookies and
// sign in as a tab does. (The Storage Access API is no way across: it lets a third-party frame ask for its own
// cookies within one browser's jar, and an installed app's jar is another jar.)
//
// So the app hands its sign-in to Safari (src/lib/sign-in.ts sends such an app to /api/auth/handoff/start):
// 1. The app (/start): aui-auth's own login runs as for a tab, so the sign-in's flow cookie (its PKCE verifier and
//    nonce) is in the app's jar; the hand-off is written down under the flow's OAuth state, with a six-digit code,
//    and the app waits at /api/auth/handoff, which shows the code and reloads every two seconds.
// 2. Safari (/open, opened with x-safari-https:, which leaves the app for Safari itself): the person types the code
//    their app shows. Safari never shows it: what the link's page shows, whoever sent the link chose. The right code
//    confirms the hand-off and sets a cookie naming the state in Safari's jar, and Safari goes to accounts, where its
//    session (Google's included) signs in with a tap or none. Five wrong codes end the hand-off.
// 3. accounts' answer comes back to Safari's /api/auth/callback with the state; carrying the confirmation's cookie,
//    it is kept for the app (once) instead of signing Safari in, and Safari says to go back to the app.
// 4. The app's next reload takes the answer (once, which ends the hand-off) and runs aui-auth's callback with it in
//    the app's jar, where the flow cookie is: the code is exchanged with its PKCE verifier, and the app is signed in.
//
// accounts' code is worth nothing without the app's flow cookie, and accounts takes it once. A hand-off lasts ten
// minutes, as the flow cookie does. Only a browser whose person typed the app's code at /open lends it its sign-in:
// accounts' answer in any other browser, or for any other state, goes to aui-auth as ever. So someone who sends a
// person their own /open link gets nothing unless the person also types the code from the sender's screen, as with a
// device login's code; the page says to close it if they didn't just tap Sign in in the Alto app.
import { requestOrigin, sanitizeReturnPath } from "aui-auth";
import { cookieOf } from "../cloud/oauth-signin";
import { page } from "./members-only";

export const HANDOFF = "/api/auth/handoff";
const CALLBACK = "/api/auth/callback";
/** aui-auth's state: 16 random bytes, base64url. */
const STATE = /^[A-Za-z0-9_-]{16,64}$/;
const COOKIE_SECONDS = 600;
/** The app's code: six digits, typed in Safari. */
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

/** The app's cookie (`wait`: which hand-off it waits on) or Safari's (`ok`: which one its person confirmed). */
function cookieName(request: Request, kind: "wait" | "ok"): string {
  return new URL(requestOrigin(request)).protocol === "https:" ? `__Host-alto.handoff.${kind}` : `alto.handoff.${kind}`;
}
function setCookie(request: Request, kind: "wait" | "ok", value: string, seconds: number): string {
  const secure = cookieName(request, kind).startsWith("__Host-");
  return `${cookieName(request, kind)}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}${secure ? "; Secure" : ""}`;
}
const cookie = (request: Request, kind: "wait" | "ok") => cookieOf(request.headers.get("cookie"), cookieName(request, kind));

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const PIN_STYLE = "margin: 4px 0; color: var(--ink); font: 600 28px/36px ui-monospace, SFMono-Regular, Menlo, monospace; letter-spacing: 0.2em";

function noStore(res: Response, ...cookies: string[]): Response {
  res.headers.set("Cache-Control", "no-store");
  for (const c of cookies) res.headers.append("Set-Cookie", c);
  return res;
}

function ended(): Response {
  return noStore(page(410, `<p>This sign-in has ended. Start it again in the Alto app.</p>`));
}

async function started(store: HandoffStore, id: string | null): Promise<(Started & { pin: string; done: boolean }) | null> {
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
      `<p>Sign in to the Alto app on this device: type the code the Alto app shows.</p>
${again}<form method="post" action="${HANDOFF}/open?h=${id}" style="display: flex; flex-direction: column; align-items: center; gap: 12px">
<input name="pin" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="off" required autofocus aria-label="Code" style="width: 9ch; height: 44px; border: 0; border-radius: 10px; box-shadow: inset 0 0 0 1px var(--line); background: none; text-align: center; ${PIN_STYLE}">
<nav><button>Continue</button></nav>
</form>
<p>If you didn't just tap Sign in in the Alto app, close this page.</p>`,
    ),
  );
}

/** /api/auth/handoff/* and a confirmed browser's /api/auth/callback; null for the rest of /api/auth. */
export async function handoffRoute(request: Request, deps: HandoffDeps): Promise<Response | null> {
  const url = new URL(request.url);
  const method = request.method.toUpperCase();
  const id = url.searchParams.get("h");

  if (url.pathname === `${HANDOFF}/start`) {
    if (method !== "GET") return Response.json({ error: "method_not_allowed" }, { status: 405 });
    const back = sanitizeReturnPath(url.searchParams.get("return"));
    const login = await deps.auth(new Request(new URL(`/api/auth/login?${new URLSearchParams({ return: back })}`, url), { headers: request.headers }));
    const authorize = URL.parse(login?.headers.get("location") ?? "");
    const state = authorize?.searchParams.get("state");
    // Not a way to accounts (an origin accounts didn't take: aui-auth's error page): its own answer.
    if (!login || login.status !== 302 || !authorize || !state || !STATE.test(state)) return login;
    const pin = String(crypto.getRandomValues(new Uint32Array(1))[0]! % 1_000_000).padStart(6, "0");
    try {
      await deps.store.start(state, JSON.stringify({ authorize: authorize.href, back } satisfies Started), pin);
    } catch {
      // No record to hand off through (a cloud a deploy behind): signs in here, as before.
      return login;
    }
    const res = new Response(null, { status: 302, headers: { Location: `${HANDOFF}?h=${state}` } });
    for (const c of login.headers.getSetCookie()) res.headers.append("Set-Cookie", c);
    return noStore(res, setCookie(request, "wait", state, COOKIE_SECONDS));
  }

  if (url.pathname === HANDOFF) {
    if (method !== "GET") return Response.json({ error: "method_not_allowed" }, { status: 405 });
    const h = await started(deps.store, id);
    if (!h) return noStore(ended(), setCookie(request, "wait", "", 0));
    // Only the app that started it waits on it (/open is the page for the browser).
    if (cookie(request, "wait") !== id) return noStore(page(403, `<p>This page is the Alto app's. Open the sign-in link in your browser instead.</p>`));
    if (h.done) {
      const answer = await deps.store.take(id!);
      if (answer) {
        const res = await deps.auth(new Request(new URL(`${CALLBACK}?${answer}`, url), { headers: request.headers }));
        if (res) return noStore(new Response(res.body, res), setCookie(request, "wait", "", 0));
      }
    }
    const open = new URL(`${HANDOFF}/open?h=${id}`, requestOrigin(request)).href;
    const here = `/api/auth/login?${new URLSearchParams({ return: h.back })}`;
    const res = page(
      200,
      `<p>Sign in with Safari, where you're already signed in to Google.</p>
<p style="${PIN_STYLE}">${h.pin}</p>
<p>Type this code in Safari, then come back here.</p>
<nav><a href="x-safari-${escape(open)}">Continue in Safari</a><a href="${escape(here)}">Sign in here instead</a></nav>
<p style="margin-top: 12px; font-size: 12px; line-height: 16px; overflow-wrap: anywhere">If Safari doesn't open, open this link there: ${escape(open)}</p>`,
    );
    // Back from Safari, the page reloads and finds the answer.
    res.headers.set("Refresh", "2");
    return noStore(res);
  }

  if (url.pathname === `${HANDOFF}/open`) {
    const h = await started(deps.store, id);
    if (!h || h.done) return ended();
    if (method === "GET") return askPin(id!, 200);
    if (method !== "POST") return Response.json({ error: "method_not_allowed" }, { status: 405 });
    // Only this page's own form confirms: another site can't post it for the person.
    if (request.headers.get("origin") !== requestOrigin(request)) return Response.json({ error: "cross_origin" }, { status: 403 });
    const typed = (new URLSearchParams(await request.text()).get("pin") ?? "").replace(/\s/g, "");
    let check: Awaited<ReturnType<HandoffStore["confirm"]>>;
    try {
      check = await deps.store.confirm(id!, PIN.test(typed) ? typed : "");
    } catch {
      check = null; // A cloud a deploy behind: no confirming.
    }
    if (!check) return ended();
    if (!check.ok) return check.left > 0 ? askPin(id!, 400, check.left) : ended();
    return noStore(new Response(null, { status: 303, headers: { Location: h.authorize } }), setCookie(request, "ok", id!, COOKIE_SECONDS));
  }

  if (url.pathname === CALLBACK && method === "GET") {
    const state = url.searchParams.get("state");
    if (!state || cookie(request, "ok") !== state) return null;
    const kept = await deps.store.finish(state, url.search.slice(1));
    const clear = setCookie(request, "ok", "", 0);
    if (!kept) return noStore(ended(), clear);
    return noStore(page(200, `<p>Done. Go back to the Alto app: it signs in there.</p>`), clear);
  }
  return null;
}
