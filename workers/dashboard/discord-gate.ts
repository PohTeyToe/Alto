// Alto's beta gate (AUI-1169): while ALTO_DISCORD_GATE is "1" (wrangler.jsonc and wrangler.alto.jsonc), someone signed in
// uses Alto only once their account is linked to a Discord account that is in Alto's Discord server. Signed out is as it
// was. The cloud keeps the links and asks Discord (workers/cloud/discord.ts, which says how); this file is the browser's
// side: the gate page, Connect Discord and Discord's callback.
//
//   GET /api/auth/discord/start?return=<path>   Connect Discord: to Discord's consent page (signed out: sign in first)
//   GET /api/auth/discord/callback?code&state   Discord's answer: links the account (joining the server when needed),
//                                               then back to <path>. Only a browser signed in as the account that
//                                               started it may finish it (signed out: sign in first, then on).
//
// Pages and the shell's API calls are gated here (worker.ts shellFile, cloud); CLIs, agents and Agentbase hosts by the
// cloud, which the dashboard tells with DISCORD_GATE (worker.ts gateHeaders). An installed Safari app keeps its cookies
// apart from Safari's, and Discord's page may open in Safari: the flow's state lives in the cloud, so it finishes in
// whichever browser comes back, once that browser is signed in as the same account. The installed app then passes on its
// next load (Check again).
import type { Session } from "aui-auth";
import { sanitizeReturnPath } from "aui-auth";
import { page } from "./members-only";

export const DISCORD_START = "/api/auth/discord/start";
export const DISCORD_CALLBACK = "/api/auth/discord/callback";
/** Where Discord sends people back: registered in the "nom" application's OAuth2 redirects. Only alto-os.com's. */
const REDIRECT_ORIGIN = "https://alto-os.com";

export type DiscordAccess = "member" | "unlinked" | "left";
export type DiscordFinishError = "expired" | "other-account" | "not-configured" | "discord" | "join";

/** The cloud's side (workers/cloud/shell-entry.ts). */
export interface DiscordCloud {
  discordAccess(user: string): Promise<DiscordAccess>;
  discordBegin(user: string, back: string, redirect: string): Promise<string>;
  discordFinish(user: string, state: string, code: string, redirect: string): Promise<{ back: string } | { error: DiscordFinishError }>;
}

/** The one switch. */
export const discordGateOn = (env: { ALTO_DISCORD_GATE?: string }) => env.ALTO_DISCORD_GATE === "1";

/** Who this isolate found in the server lately, until when: a page's many calls ask the cloud once a minute. */
const seen = new Map<string, number>();
const SEEN_MS = 60_000;

/** Whether a signed-in person passes the gate. When the cloud can't say, they pass (logged): its own checks still stand. */
export async function discordAccessOf(cloud: DiscordCloud, user: string): Promise<DiscordAccess> {
  if ((seen.get(user) ?? 0) > Date.now()) return "member";
  let access: DiscordAccess;
  try {
    access = await cloud.discordAccess(user);
  } catch (e) {
    console.log(JSON.stringify({ src: "alto", event: "discord-gate-unavailable", error: e instanceof Error ? e.name : "unknown" }));
    return "member";
  }
  if (access === "member") {
    if (seen.size >= 10_000) seen.clear();
    seen.set(user, Date.now() + SEEN_MS);
  } else seen.delete(user);
  return access;
}

const userOf = (session: Session) => session.principal.sub;

/**
 * The gate's answer for a signed-in person, or null when they pass (or the gate is off, or nobody is signed in). A page
 * load gets the gate page; anything else 403 discord-required.
 */
export async function discordRefusal(request: Request, session: Session | null | undefined, env: { ALTO_DISCORD_GATE?: string }, cloud: DiscordCloud | undefined, pageLoad: boolean): Promise<Response | null> {
  if (!discordGateOn(env) || !session || !cloud) return null;
  const access = await discordAccessOf(cloud, userOf(session));
  if (access === "member") return null;
  if (!pageLoad) {
    return Response.json(
      { error: "discord-required", message: "Alto is in beta: join Alto's Discord to continue." },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }
  const url = new URL(request.url);
  return gatePage(access === "left" ? "You're no longer in Alto's Discord." : "", url.pathname + url.search);
}

/** The gate page: Connect Discord (back to `back`), Check again, Sign out. */
function gatePage(lead: string, back: string, problem?: string): Response {
  const start = `${DISCORD_START}?${new URLSearchParams({ return: sanitizeReturnPath(back) })}`;
  const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const res = page(
    403,
    `<p>${problem ? `${esc(problem)} ` : lead ? `${esc(lead)} ` : ""}Alto is in beta: join our Discord to continue.</p>
<nav><a href="${esc(start)}">Connect Discord</a><a href="${esc(sanitizeReturnPath(back))}">Check again</a><form method="post" action="/api/auth/logout"><button>Sign out</button></form></nav>`,
  );
  res.headers.set("Cache-Control", "no-store");
  return res;
}

/** To sign in first, then on to `path`. */
const signInFirst = (path: string) =>
  new Response(null, { status: 302, headers: { Location: `/api/auth/login?${new URLSearchParams({ return: path })}`, "Cache-Control": "no-store" } });

const PROBLEMS: Record<DiscordFinishError, string> = {
  expired: "That Discord sign-in isn't one Alto is waiting for: it ran out, or was used already.",
  "other-account": "That Discord sign-in was started by another Alto account.",
  "not-configured": "Connecting Discord isn't set up yet.",
  discord: "Connecting Discord didn't finish.",
  join: "Discord didn't let this account join the server.",
};

/**
 * /api/auth/discord/start and /callback, or null for another path. `session` resolves the browser's sign-in (with the
 * cookies its renewal sets).
 */
export async function discordAuthRoute(
  request: Request,
  deps: { cloud: DiscordCloud | undefined; on: boolean; session: () => Promise<{ session: Session | null; setCookies: string[] }> },
): Promise<Response | null> {
  const url = new URL(request.url);
  if (url.pathname !== DISCORD_START && url.pathname !== DISCORD_CALLBACK) return null;
  if (request.method !== "GET") return new Response(null, { status: 405, headers: { Allow: "GET" } });
  const back = sanitizeReturnPath(url.searchParams.get("return") ?? "/");
  if (!deps.on || !deps.cloud) return new Response(null, { status: 302, headers: { Location: url.pathname === DISCORD_START ? back : "/", "Cache-Control": "no-store" } });
  // Discord comes back to alto-os.com only: a start elsewhere (appos's own host) goes there first.
  if (url.origin !== REDIRECT_ORIGIN && !/^http:\/\/localhost(:\d+)?$/.test(url.origin)) {
    return new Response(null, { status: 302, headers: { Location: `${REDIRECT_ORIGIN}${url.pathname}${url.search}`, "Cache-Control": "no-store" } });
  }
  const redirect = `${url.origin}${DISCORD_CALLBACK}`;
  const { session, setCookies } = await deps.session();
  const withCookies = (res: Response) => {
    for (const c of setCookies) res.headers.append("Set-Cookie", c);
    res.headers.set("Referrer-Policy", "no-referrer");
    return res;
  };
  if (!session) return withCookies(signInFirst(url.pathname + url.search));
  const user = userOf(session);
  if (url.pathname === DISCORD_START) {
    const to = await deps.cloud.discordBegin(user, back, redirect);
    return withCookies(new Response(null, { status: 302, headers: { Location: to, "Cache-Control": "no-store" } }));
  }
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  // Declined on Discord's page (error=access_denied), or anything else Discord sent instead of a code.
  if (!code || !state) return withCookies(gatePage("Discord wasn't connected.", "/"));
  const done = await deps.cloud.discordFinish(user, state, code, redirect);
  if ("error" in done) return withCookies(gatePage("", "/", PROBLEMS[done.error]));
  seen.delete(user);
  return withCookies(new Response(null, { status: 303, headers: { Location: sanitizeReturnPath(done.back), "Cache-Control": "no-store" } }));
}
