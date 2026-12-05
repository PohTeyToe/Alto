// GitHub, for the cloud suites (APPOS_TEST_GITHUB = <mock>/__mock/github): its OAuth web flow under /web and a few
// REST routes under /api, enough for appOS's GitHub service (cloud/github.ts) and the apps that use it.
//
// OAuth: GET /web/login/oauth/authorize signs in whoever ?login= (or the mock_github cookie) names, else "octo", and
// sends the browser back to redirect_uri with code=<login>.<random> and the state. POST /web/login/oauth/access_token
// trades a code (or a refresh token) for an access token that expires in 8 hours, as GitHub Apps' user tokens do.
// DELETE /api/applications/<client>/grant (basic auth: the App's id and secret) ends every token of that user's.
//
// API: GET /api/user; GET /api/repos/<o>/<r> with permissions from POST /__control/github { repos: { "o/r":
// { login: "admin" | "write" | "read" } } } (a repo a login has nothing on is 404, as GitHub answers for a private
// repo); GET /api/repos/<o>/<r>/pulls/<n>; POST /api/graphql echoes its query; anything else 404. Every API call is
// recorded with the token it carried (GET /__control/github-calls), so tests see what reached GitHub.
import { randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";

export const CLIENT_ID = "Iv1.test-client";
const CLIENT_SECRET = "test-client-secret";

const codes = new Map<string, string>();
const tokens = new Map<string, string>();
const refreshes = new Map<string, string>();
const repos: Record<string, Record<string, string>> = {};
const calls: { method: string; path: string; authorization: string | null; login: string | null; body?: string }[] = [];

const LEVELS: Record<string, Record<string, boolean>> = {
  admin: { admin: true, maintain: true, push: true, triage: true, pull: true },
  write: { admin: false, maintain: false, push: true, triage: true, pull: true },
  read: { admin: false, maintain: false, push: false, triage: false, pull: true },
};

function reply(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", ...headers });
  res.end(body === null ? undefined : JSON.stringify(body));
}

function cookie(req: IncomingMessage, name: string) {
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return undefined;
}

function issue(login: string) {
  const access = `ghu_mock_${login}_${randomBytes(6).toString("hex")}`;
  const refresh = `ghr_mock_${randomBytes(9).toString("hex")}`;
  tokens.set(access, login);
  refreshes.set(refresh, login);
  return { access_token: access, token_type: "bearer", scope: "", expires_in: 28800, refresh_token: refresh, refresh_token_expires_in: 15897600 };
}

/** Answers the request if it is GitHub's (true), else leaves it (false). */
export async function mockGithub(req: IncomingMessage, res: ServerResponse, url: URL, readBody: () => Promise<Buffer>): Promise<boolean> {
  if (url.pathname === "/__control/github" && req.method === "POST") {
    const b = JSON.parse((await readBody()).toString()) as { repos?: typeof repos };
    // Merged login by login: suites running at once share the mock.
    for (const [full, logins] of Object.entries(b.repos ?? {})) repos[full.toLowerCase()] = { ...repos[full.toLowerCase()], ...logins };
    reply(res, 200, { ok: true });
    return true;
  }
  if (url.pathname === "/__control/github-calls") {
    reply(res, 200, calls);
    return true;
  }
  const base = "/__mock/github";
  if (!url.pathname.startsWith(`${base}/`)) return false;
  const path = url.pathname.slice(base.length);

  if (path === "/web/login/oauth/authorize" && req.method === "GET") {
    const login = url.searchParams.get("login") ?? cookie(req, "mock_github") ?? "octo";
    const redirect = url.searchParams.get("redirect_uri");
    if (url.searchParams.get("client_id") !== CLIENT_ID || !redirect) return reply(res, 400, { error: "bad client" }), true;
    const code = `${login}.${randomBytes(6).toString("hex")}`;
    codes.set(code, login);
    const back = new URL(redirect);
    back.searchParams.set("code", code);
    back.searchParams.set("state", url.searchParams.get("state") ?? "");
    res.writeHead(302, { location: back.toString() });
    res.end();
    return true;
  }
  if (path === "/web/login/oauth/access_token" && req.method === "POST") {
    const form = new URLSearchParams((await readBody()).toString());
    if (form.get("client_id") !== CLIENT_ID || form.get("client_secret") !== CLIENT_SECRET) return reply(res, 200, { error: "incorrect_client_credentials" }), true;
    if (form.get("grant_type") === "refresh_token") {
      const login = refreshes.get(form.get("refresh_token") ?? "");
      if (!login) return reply(res, 200, { error: "bad_refresh_token" }), true;
      refreshes.delete(form.get("refresh_token")!);
      return reply(res, 200, issue(login)), true;
    }
    const login = codes.get(form.get("code") ?? "");
    if (!login) return reply(res, 200, { error: "bad_verification_code", error_description: "The code passed is incorrect or expired." }), true;
    codes.delete(form.get("code")!);
    return reply(res, 200, issue(login)), true;
  }
  if (!path.startsWith("/api/")) return false;
  const api = path.slice(4);
  const raw = (await readBody()).toString();
  const authorization = req.headers.authorization ?? null;

  if (req.method === "DELETE" && /^\/applications\/[^/]+\/grant$/.test(api)) {
    if (authorization !== `Basic ${Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString("base64")}`) return reply(res, 401, { message: "Bad credentials" }), true;
    const token = (JSON.parse(raw || "{}") as { access_token?: string }).access_token ?? "";
    const login = tokens.get(token);
    for (const [t, l] of tokens) if (l === login) tokens.delete(t);
    calls.push({ method: "DELETE", path: api, authorization: "basic", login: login ?? null });
    reply(res, login ? 204 : 404, null);
    return true;
  }

  const login = authorization?.startsWith("Bearer ") ? (tokens.get(authorization.slice(7)) ?? null) : null;
  calls.push({ method: req.method ?? "GET", path: api + url.search, authorization, login, ...(raw ? { body: raw } : {}) });
  if (!login) return reply(res, 401, { message: "Bad credentials" }), true;

  if (api === "/user" && req.method === "GET") return reply(res, 200, { login, id: login.length * 1000 + 7, avatar_url: `https://avatars.mock.test/${login}.png`, email: null }), true;
  const repo = /^\/repos\/([^/]+)\/([^/]+)(\/.*)?$/.exec(api);
  if (repo) {
    const full = `${repo[1]}/${repo[2]}`;
    const level = repos[full.toLowerCase()]?.[login];
    if (!level) return reply(res, 404, { message: "Not Found" }), true;
    if (!repo[3] && req.method === "GET") {
      return reply(res, 200, { full_name: full, private: true, owner: { login: repo[1], type: "Organization" }, permissions: LEVELS[level] }, { etag: `"${full}"` }), true;
    }
    const pull = /^\/pulls\/(\d+)$/.exec(repo[3] ?? "");
    if (pull && req.method === "GET") {
      return reply(res, 200, { number: Number(pull[1]), title: `Pull ${pull[1]} of ${full}`, state: "open", head: { sha: "a".repeat(40) } }), true;
    }
    if (req.method !== "GET" && !LEVELS[level]!.push) return reply(res, 403, { message: "Resource not accessible by integration" }), true;
    return reply(res, req.method === "POST" ? 201 : 200, { ok: true, method: req.method, path: api }), true;
  }
  if (api === "/graphql" && req.method === "POST") return reply(res, 200, { data: { echo: (JSON.parse(raw) as { query: string }).query } }), true;
  reply(res, 404, { message: "Not Found" });
  return true;
}
