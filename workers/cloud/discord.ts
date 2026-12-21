// Alto's beta gate (AUI-1169, Simon, Dec 21 2026): while it's on, using Alto takes being in Alto's Discord server. One
// switch, the dashboard's ALTO_DISCORD_GATE (workers/dashboard/wrangler*.jsonc), turns it all on or off: the dashboard
// gates pages and the shell's API calls itself (workers/dashboard/discord-gate.ts), and sends DISCORD_GATE on the
// requests whose sign-in only the cloud sees (CLIs, agents' refreshes, Agentbase hosts), as it does members-only's.
//
// Each Alto account links one Discord account, by Discord's OAuth (scopes identify and guilds.join): the dashboard's
// Connect Discord (/api/auth/discord/start) and its callback, with this file doing the parts that need the secrets
// (DISCORD_CLIENT_SECRET, DISCORD_BOT_TOKEN, Worker secrets of this Worker). Joining is one click: the callback adds the
// person to the server with their token (PUT /guilds/{guild}/members/{user}) when they aren't in it yet. A Discord account
// links one Alto account: linking it to another moves it there, and the first gates again.
//
// Whether a linked person is still in the server is asked with the bot (GET /guilds/{guild}/members/{user}), at most every
// CHECK_MS while they were in it (LEFT_CHECK_MS while they weren't), and kept in the Directory. When Discord can't answer
// (down, rate limited, no bot token), what was kept decides: someone in the server stays in (logged as
// discord-check-failed), so a Discord outage locks out nobody already in. Someone never linked is gated whatever Discord says.
//
// The flow's state is kept here, not in a cookie: an installed Safari app keeps cookies apart from Safari's, and Discord's
// page may open in either. The state names the Alto account that started it, and the callback takes it only from a
// browser signed in as that same account (the dashboard checks the session), so nobody can link their Discord to someone
// else's account, nor someone's Discord to theirs, with a link they send. PKCE (S256) binds the code to the flow too.
import type { Sql } from "./drive";

/** On a request from the dashboard: the beta gate is on (its value "1"). Only the dashboard's binding reaches the cloud. */
export const DISCORD_GATE = "x-alto-discord-gate";
/** Alto's Discord server. */
export const DISCORD_GUILD = "1584485721329106996";
/** The Discord application people connect: "nom". */
export const DISCORD_CLIENT_ID = "1584486043778814098";
const API = "https://discord.com/api/v10";
const AUTHORIZE = "https://discord.com/oauth2/authorize";
const SCOPES = "identify guilds.join";
/** How long a kept "in the server" stands before the bot is asked again. */
const CHECK_MS = 10 * 60_000;
/** The same for "not in the server": shorter, so someone who joined by the invite gets in soon. */
const LEFT_CHECK_MS = 60_000;
/** A flow's life, Connect Discord to the callback. */
const FLOW_MS = 10 * 60_000;
const TIMEOUT_MS = 5000;
const SNOWFLAKE = /^\d{15,21}$/;
const STATE = /^[A-Za-z0-9_-]{43}$/;

export type DiscordAccess = "member" | "unlinked" | "left";

/** What a refused CLI, agent or host is told. */
export const DISCORD_REQUIRED = "Alto is in beta: join Alto's Discord to use it. Open https://alto-os.com and connect Discord.";
export type DiscordEnv = { DISCORD_CLIENT_SECRET?: string; DISCORD_BOT_TOKEN?: string };
type Log = (event: string, fields: Record<string, unknown>) => void;

/** The Directory's part of it (workers/cloud/worker.ts Directory): links, their last check, and flows under way. */
export class DiscordLinks {
  constructor(private readonly sql: Sql) {
    sql.exec(`CREATE TABLE IF NOT EXISTS discord_links (user TEXT PRIMARY KEY, discord TEXT NOT NULL UNIQUE, member INTEGER NOT NULL, checked INTEGER NOT NULL, linked INTEGER NOT NULL)`);
    sql.exec(`CREATE TABLE IF NOT EXISTS discord_flows (state TEXT PRIMARY KEY, user TEXT NOT NULL, verifier TEXT NOT NULL, back TEXT NOT NULL, until INTEGER NOT NULL)`);
  }

  linkOf(user: string): { discord: string; member: boolean; checked: number } | null {
    const r = this.sql.exec(`SELECT discord, member, checked FROM discord_links WHERE user = ?`, user).toArray()[0];
    return r ? { discord: r.discord as string, member: r.member === 1, checked: r.checked as number } : null;
  }

  /** Links `discord` to `user`, in the server as of now; it leaves whichever account had it. Answers whether it moved. */
  link(user: string, discord: string, now: number): boolean {
    const moved = this.sql.exec(`DELETE FROM discord_links WHERE discord = ? AND user != ? RETURNING user`, discord, user).toArray().length > 0;
    this.sql.exec(
      `INSERT INTO discord_links (user, discord, member, checked, linked) VALUES (?, ?, 1, ?, ?) ON CONFLICT (user) DO UPDATE SET discord = excluded.discord, member = 1, checked = excluded.checked, linked = excluded.linked`,
      user, discord, now, now,
    );
    return moved;
  }

  /** What the bot said of a link, if the account still links that Discord account (it may have changed meanwhile). */
  noteCheck(user: string, discord: string, member: boolean, now: number): void {
    this.sql.exec(`UPDATE discord_links SET member = ?, checked = ? WHERE user = ? AND discord = ?`, member ? 1 : 0, now, user, discord);
  }

  /** A new flow for `user`, coming back to `back`: its state and PKCE verifier. A person has at most a few under way. */
  begin(user: string, back: string, now: number): { state: string; verifier: string } {
    this.sql.exec(`DELETE FROM discord_flows WHERE until <= ?`, now);
    this.sql.exec(`DELETE FROM discord_flows WHERE user = ? AND state NOT IN (SELECT state FROM discord_flows WHERE user = ? ORDER BY until DESC LIMIT 4)`, user, user);
    const state = randomB64(32);
    const verifier = randomB64(32);
    this.sql.exec(`INSERT INTO discord_flows (state, user, verifier, back, until) VALUES (?, ?, ?, ?, ?)`, state, user, verifier, back, now + FLOW_MS);
    return { state, verifier };
  }

  /** Takes a flow, once: its account, verifier and way back; null when there is none, or it's over. */
  take(state: string, now: number): { user: string; verifier: string; back: string } | null {
    const r = this.sql.exec(`DELETE FROM discord_flows WHERE state = ? RETURNING user, verifier, back, until`, state).toArray()[0];
    if (!r || (r.until as number) <= now) return null;
    return { user: r.user as string, verifier: r.verifier as string, back: r.back as string };
  }
}

/** The Directory's methods this file calls (workers/cloud/worker.ts Directory). */
export interface DiscordStore {
  discordLinkOf(user: string): Promise<{ discord: string; member: boolean; checked: number } | null>;
  discordLink(user: string, discord: string): Promise<boolean>;
  discordNoteCheck(user: string, discord: string, member: boolean): Promise<void>;
  discordBegin(user: string, back: string): Promise<{ state: string; verifier: string }>;
  discordTake(state: string): Promise<{ user: string; verifier: string; back: string } | null>;
}

function randomB64(n: number): string {
  return b64url(crypto.getRandomValues(new Uint8Array(n)));
}
function b64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Whether `user` may use Alto now, by their link and the server (see the top of this file). */
export async function discordAccess(store: DiscordStore, env: DiscordEnv, user: string, log: Log, fetchImpl: typeof fetch = fetch): Promise<DiscordAccess> {
  const link = await store.discordLinkOf(user);
  if (!link) return "unlinked";
  const kept: DiscordAccess = link.member ? "member" : "left";
  if (Date.now() - link.checked < (link.member ? CHECK_MS : LEFT_CHECK_MS)) return kept;
  const inServer = await guildMember(env, link.discord, log, fetchImpl);
  if (inServer === undefined) {
    log("discord-check-failed", { kept });
    return kept;
  }
  await store.discordNoteCheck(user, link.discord, inServer);
  if (link.member && !inServer) log("discord-left", {});
  return inServer ? "member" : "left";
}

/** Whether a Discord account is in Alto's server, by the bot; undefined when Discord didn't say. */
async function guildMember(env: DiscordEnv, discord: string, log: Log, fetchImpl: typeof fetch): Promise<boolean | undefined> {
  if (!env.DISCORD_BOT_TOKEN) return undefined;
  try {
    const res = await fetchImpl(`${API}/guilds/${DISCORD_GUILD}/members/${discord}`, {
      headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    await res.body?.cancel();
    if (res.ok) return true;
    // 10007 Unknown Member (and 10013 Unknown User): not in the server.
    if (res.status === 404) return false;
    log("discord-member-status", { status: res.status });
    return undefined;
  } catch (e) {
    log("discord-member-status", { error: e instanceof Error ? e.name : "unknown" });
    return undefined;
  }
}

/** Where Connect Discord sends the person: Discord's consent page, with a new flow's state and PKCE challenge. */
export async function discordBegin(store: DiscordStore, user: string, back: string, redirect: string): Promise<string> {
  const { state, verifier } = await store.discordBegin(user, back);
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
  const q = new URLSearchParams({
    response_type: "code",
    client_id: DISCORD_CLIENT_ID,
    scope: SCOPES,
    redirect_uri: redirect,
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
    // Someone who connected before isn't asked to approve again.
    prompt: "none",
  });
  return `${AUTHORIZE}?${q}`;
}

/** Why a callback didn't link: the flow was over or unknown, it was another account's, or Discord refused a step. */
export type DiscordFinishError = "expired" | "other-account" | "not-configured" | "discord" | "join";

/**
 * Discord's callback for `user` (the browser's signed-in account): takes the flow, exchanges the code, learns the
 * Discord account, adds it to the server when it isn't in it, and links it. Answers the path to go back to.
 */
export async function discordFinish(
  store: DiscordStore,
  env: DiscordEnv,
  user: string,
  state: string,
  code: string,
  redirect: string,
  log: Log,
  keep: (p: Promise<unknown>) => void,
  fetchImpl: typeof fetch = fetch,
): Promise<{ back: string } | { error: DiscordFinishError }> {
  if (!STATE.test(state) || !code || code.length > 512) return { error: "expired" };
  const flow = await store.discordTake(state);
  if (!flow) return { error: "expired" };
  if (flow.user !== user) {
    log("discord-link-refused", { reason: "other-account" });
    return { error: "other-account" };
  }
  if (!env.DISCORD_CLIENT_SECRET || !env.DISCORD_BOT_TOKEN) return { error: "not-configured" };
  const basic = `Basic ${btoa(`${DISCORD_CLIENT_ID}:${env.DISCORD_CLIENT_SECRET}`)}`;
  let token: string;
  try {
    const res = await fetchImpl(`${API}/oauth2/token`, {
      method: "POST",
      headers: { Authorization: basic, "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: redirect, code_verifier: flow.verifier }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const body = (await res.json().catch(() => null)) as { access_token?: unknown; scope?: unknown } | null;
    const scopes = typeof body?.scope === "string" ? body.scope.split(" ") : [];
    if (!res.ok || typeof body?.access_token !== "string" || !scopes.includes("identify") || !scopes.includes("guilds.join")) {
      log("discord-link-failed", { step: "token", status: res.status });
      return { error: "discord" };
    }
    token = body.access_token;
  } catch (e) {
    log("discord-link-failed", { step: "token", error: e instanceof Error ? e.name : "unknown" });
    return { error: "discord" };
  }
  // The person's token is needed only for these two calls: revoked after, whatever happens.
  const revoke = () =>
    keep(
      fetchImpl(`${API}/oauth2/token/revoke`, {
        method: "POST",
        headers: { Authorization: basic, "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ token, token_type_hint: "access_token" }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      }).then((r) => r.body?.cancel(), () => {}),
    );
  try {
    const me = await fetchImpl(`${API}/users/@me`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    const id = ((await me.json().catch(() => null)) as { id?: unknown } | null)?.id;
    if (!me.ok || typeof id !== "string" || !SNOWFLAKE.test(id)) {
      log("discord-link-failed", { step: "me", status: me.status });
      return { error: "discord" };
    }
    // 201: added; 204: already in it. A ban answers 403.
    const join = await fetchImpl(`${API}/guilds/${DISCORD_GUILD}/members/${id}`, {
      method: "PUT",
      headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ access_token: token }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    await join.body?.cancel();
    if (join.status !== 201 && join.status !== 204) {
      log("discord-link-failed", { step: "join", status: join.status });
      return { error: "join" };
    }
    const moved = await store.discordLink(user, id);
    log("discord-linked", { joined: join.status === 201, moved });
    return { back: flow.back };
  } catch (e) {
    log("discord-link-failed", { step: "link", error: e instanceof Error ? e.name : "unknown" });
    return { error: "discord" };
  } finally {
    revoke();
  }
}
