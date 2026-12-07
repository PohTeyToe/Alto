// One GithubAccount Durable Object per signed-in user: their GitHub sign-in to appOS's GitHub App (sealed), who it
// is (login and avatar, for Settings), and which apps they allowed to use it, with what scopes. Every GitHub call an
// app makes through appOS runs here (call), so the token never leaves this object: no route returns it and nothing
// logs it. The rules (what a scope allows, the OAuth calls) are cloud/github.ts; the spec is 01-spec/09-github.md.
//
// The token is AES-GCM encrypted with APPOS_AI_KEYS_SECRET (the cloud secret that seals AI keys), bound to
// "github:" + the user's id, so a ciphertext opens only as this user's GitHub sign-in.
import { DurableObject } from "cloudflare:workers";
import { keysKey, openKey, sealKey } from "./ai-keys";
import {
  CONNECT_TTL_MS,
  GithubRefusal,
  answerOf,
  authorizeUrl,
  checkRequest,
  exchangeCode,
  githubBases,
  grantedScopes,
  needsRefresh,
  outgoingHeaders,
  refreshTokens,
  refusal,
  revokeGrant,
  whoIs,
  type GithubAnswer,
  type GithubApp,
  type GithubRefusalCode,
  type GithubTokens,
} from "./github";
import type { GithubScope } from "../src/lib/swbn/manifest";

export interface GithubEnv {
  APPOS_AI_KEYS_SECRET?: string;
  /** appOS's GitHub App: its client id and secret (Worker secrets). Without them GitHub is "not-configured". */
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  /** appOS's GitHub App's slug (a var): Settings links to installing it, for private repositories. */
  GITHUB_APP_SLUG?: string;
  /** Tests: GitHub's web and API on a mock (…/web, …/api). Refused in production. */
  APPOS_TEST_GITHUB?: string;
  APPOS_ENV?: string;
}

/** What a user decided for one app: allowed or not, and the scopes they allowed. */
export interface GithubPolicy {
  allowed: boolean;
  scopes: GithubScope[];
}

export interface GithubSummary {
  /** appOS has a GitHub App to sign in to. */
  configured: boolean;
  /** Who the user is connected as; null when not connected. */
  connected: { login: string; avatar?: string; at: number } | null;
  /** Per app DID: the user's decision. */
  apps: Record<string, GithubPolicy>;
  /** Where to install appOS's GitHub App on an account or organization, for its private repositories. */
  install?: string;
}

/** What one call of an app's carries besides the request: whose app, and what its manifest declares. */
export interface GithubCaller {
  app: string;
  declared: GithubScope[] | undefined;
}

export type GithubResult = { ok: GithubAnswer } | { refused: GithubRefusalCode; message: string };

interface Sealed {
  iv: string;
  ct: string;
}

/** The GitHub App this cloud signs in to, or undefined while it has none. */
export function githubApp(env: GithubEnv, f?: typeof fetch): GithubApp | undefined {
  if (env.APPOS_TEST_GITHUB && env.APPOS_ENV === "production") throw new Error("APPOS_TEST_GITHUB is set in production");
  if (!env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET) return undefined;
  return { clientId: env.GITHUB_CLIENT_ID, clientSecret: env.GITHUB_CLIENT_SECRET, bases: githubBases(env.APPOS_TEST_GITHUB), ...(f ? { fetch: f } : {}) };
}

const asResult = (e: unknown): GithubResult => {
  if (e instanceof GithubRefusal) return { refused: e.code, message: e.message };
  throw e;
};

export class GithubAccount extends DurableObject<GithubEnv> {
  /** One refresh at a time: parallel calls near the token's end share it. */
  #refreshing?: Promise<GithubTokens>;

  get #kv() {
    return this.ctx.storage.kv;
  }

  #bind(user: string) {
    const had = this.#kv.get<string>("user");
    if (had && had !== user) throw new Error("GithubAccount user mismatch");
    if (!had) this.#kv.put("user", user);
  }

  #app(): GithubApp {
    const app = githubApp(this.env);
    if (!app) throw refusal("not-configured");
    return app;
  }

  async #seal(user: string, t: GithubTokens): Promise<Sealed> {
    return sealKey(await keysKey(this.env.APPOS_AI_KEYS_SECRET), `github:${user}`, JSON.stringify(t));
  }

  async #tokens(): Promise<GithubTokens | undefined> {
    const sealed = this.#kv.get<Sealed>("token");
    const user = this.#kv.get<string>("user");
    if (!sealed || !user) return undefined;
    return JSON.parse(await openKey(await keysKey(this.env.APPOS_AI_KEYS_SECRET), `github:${user}`, sealed)) as GithubTokens;
  }

  async #store(t: GithubTokens) {
    this.#kv.put("token", await this.#seal(this.#kv.get<string>("user")!, t));
  }

  /** The sign-in gone: GitHub stopped accepting it. Settings shows Connect again. */
  #forget() {
    this.#kv.delete("token");
    this.#kv.delete("who");
  }

  /** A token to call with now, refreshed first when it is near its end. */
  async #access(): Promise<string> {
    const t = await this.#tokens();
    if (!t) throw refusal("not-connected");
    if (!needsRefresh(t)) return t.access;
    if (!t.refresh || (t.refreshExpiresAt !== undefined && t.refreshExpiresAt < Date.now())) {
      this.#forget();
      throw refusal("reconnect");
    }
    this.#refreshing ??= refreshTokens(this.#app(), t.refresh)
      .then(async (next) => {
        await this.#store(next);
        return next;
      })
      .catch((e) => {
        if (e instanceof GithubRefusal && e.code === "reconnect") this.#forget();
        throw e;
      })
      .finally(() => (this.#refreshing = undefined));
    return (await this.#refreshing).access;
  }

  summary(): GithubSummary {
    const who = this.#kv.get<{ login: string; avatar?: string; at: number }>("who");
    return {
      configured: !!githubApp(this.env),
      connected: who && this.#kv.get("token") ? who : null,
      apps: this.#kv.get<Record<string, GithubPolicy>>("policies") ?? {},
      ...(this.env.GITHUB_APP_SLUG && /^[a-z0-9-]{1,64}$/.test(this.env.GITHUB_APP_SLUG) ? { install: `https://github.com/apps/${this.env.GITHUB_APP_SLUG}/installations/new` } : {}),
    };
  }

  /** Starts a sign-in: GitHub's authorize URL, with a state only this user's finishConnect() accepts, once, for 10 minutes. */
  startConnect(user: string, redirectUri: string): { url: string } | { refused: GithubRefusalCode; message: string } {
    this.#bind(user);
    const app = githubApp(this.env);
    if (!app) return { refused: "not-configured", message: "GitHub isn't set up on this appOS yet." };
    const state = [...crypto.getRandomValues(new Uint8Array(24))].map((b) => b.toString(16).padStart(2, "0")).join("");
    const now = Date.now();
    const states = Object.fromEntries(Object.entries(this.#kv.get<Record<string, { at: number; redirectUri: string }>>("states") ?? {}).filter(([, s]) => now - s.at < CONNECT_TTL_MS));
    states[state] = { at: now, redirectUri };
    this.#kv.put("states", states);
    return { url: authorizeUrl(app, redirectUri, state) };
  }

  /** Finishes a sign-in with the code and state GitHub sent the browser back with. */
  async finishConnect(user: string, code: string, state: string): Promise<{ login: string } | { refused: GithubRefusalCode; message: string }> {
    this.#bind(user);
    try {
      const states = this.#kv.get<Record<string, { at: number; redirectUri: string }>>("states") ?? {};
      const s = states[state];
      delete states[state];
      this.#kv.put("states", states);
      if (!s || Date.now() - s.at > CONNECT_TTL_MS) throw refusal("bad-request", "That GitHub sign-in expired or isn't this account's. Connect again.");
      const app = this.#app();
      const tokens = await exchangeCode(app, code, s.redirectUri);
      const who = await whoIs(app, tokens.access);
      // A sign-in as someone else replaces the last one; its authorization stays at GitHub until they revoke it there.
      await this.#store(tokens);
      this.#kv.put("who", { login: who.login, id: who.id, ...(who.avatar ? { avatar: who.avatar } : {}), at: Date.now() });
      return { login: who.login };
    } catch (e) {
      return asResult(e) as { refused: GithubRefusalCode; message: string };
    }
  }

  /** Disconnects: GitHub ends appOS's authorization (best effort), and the token is gone from here either way. */
  async disconnect(): Promise<{ revoked: boolean }> {
    const t = await this.#tokens().catch(() => undefined);
    const app = githubApp(this.env);
    const revoked = t && app ? await revokeGrant(app, t.access) : false;
    this.#forget();
    return { revoked };
  }

  /** Sets (or with null, forgets: ask again) each app's decision. */
  setPolicies(user: string, patch: Record<string, GithubPolicy | null>) {
    this.#bind(user);
    const all = this.#kv.get<Record<string, GithubPolicy>>("policies") ?? {};
    for (const [did, p] of Object.entries(patch)) {
      if (p) all[did] = p;
      else delete all[did];
    }
    this.#kv.put("policies", all);
  }

  /**
   * One call of an app's: checked against what the app declares and what the user allowed it, then made with the
   * user's token. GitHub's 401 means the sign-in is gone: the user connects again.
   */
  async call(caller: GithubCaller, request: unknown): Promise<GithubResult> {
    try {
      if (!githubApp(this.env)) throw refusal("not-configured");
      if (!caller.declared?.length) throw refusal("not-declared");
      const policy = (this.#kv.get<Record<string, GithubPolicy>>("policies") ?? {})[caller.app];
      if (!this.#kv.get("token")) throw refusal("not-connected");
      if (!policy) throw refusal("ask");
      if (!policy.allowed) throw refusal("denied");
      const req = checkRequest(request, grantedScopes(caller.declared, policy.scopes));
      const access = await this.#access();
      const { api } = githubBases(this.env.APPOS_TEST_GITHUB);
      let res: Response;
      try {
        res = await fetch(`${api}${req.path}`, { method: req.method, headers: outgoingHeaders(req.headers, access), body: req.body, redirect: "manual" });
      } catch {
        throw refusal("unavailable");
      }
      if (res.status === 401) {
        await res.body?.cancel().catch(() => {});
        this.#forget();
        throw refusal("reconnect");
      }
      return { ok: await answerOf(res) };
    } catch (e) {
      return asResult(e);
    }
  }
}

/** A policy as the shell sends it, or undefined. */
export function parseGithubPolicy(v: unknown): GithubPolicy | null | undefined {
  if (v === null) return null;
  const p = v as { allowed?: unknown; scopes?: unknown } | undefined;
  if (typeof p?.allowed !== "boolean" || !Array.isArray(p.scopes)) return undefined;
  const scopes = [...new Set(p.scopes.filter((s): s is GithubScope => s === "read" || s === "write"))];
  if (scopes.includes("write") && !scopes.includes("read")) scopes.unshift("read");
  return { allowed: p.allowed, scopes };
}
