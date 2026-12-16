// node --test workers/cloud/agent-session-auth.test.ts
// An agent session's sign-in end to end, through oauthRoute as ShellEntry serves it and the real AgentSession (its grants,
// agents.ts) on a storage kept in memory: the consent page's flow and its code, the device grant, refresh tokens that
// rotate (and a spent one, presented again, ends the grant), and a token for one session never reaching another.
import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "esbuild-wasm";
import { createServer } from "node:http";
import { sessionTokenFits } from "./agent-sessions.ts";

const ORIGIN = "https://appos.example.test";
const SESSION = "as_AAAAAAAAAAAAAAAAAAAAAA";
const OTHER = "as_BBBBBBBBBBBBBBBBBBBBBB";
const url = (id: string) => `${ORIGIN}/agents/${id}/mcp`;

// The cloud's modules, bundled as the Worker has them; cloudflare:workers is a stand-in that keeps ctx and env.
const stub = {
  name: "cloudflare-workers",
  setup(b: any) {
    b.onResolve({ filter: /^cloudflare:workers$/ }, () => ({ path: "cf", namespace: "cf" }));
    b.onLoad({ filter: /.*/, namespace: "cf" }, () => ({
      contents: "export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } } export class WorkerEntrypoint { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }",
      loader: "js",
    }));
  },
};
async function load<T>(entry: string): Promise<T> {
  const r = await build({ entryPoints: [`${import.meta.dirname}/${entry}`], bundle: true, write: false, format: "esm", platform: "neutral", mainFields: ["module", "main"], conditions: ["workerd", "worker", "browser", "import"], external: ["node:*"], logLevel: "error", plugins: [stub] });
  return import(`data:text/javascript;base64,${Buffer.from(r.outputFiles[0]!.text).toString("base64")}`) as Promise<T>;
}
const { oauthRoute, OAUTH_FRONT } = await load<typeof import("./oauth-routes.ts")>("oauth-routes.ts");
const { AgentSession } = await load<typeof import("./agent-session.ts")>("agent-session.ts");

/** A Durable Object's storage, in memory: its KV, and SQL that keeps nothing (the lane isn't tested here). */
function memoryCtx() {
  const map = new Map<string, unknown>();
  const kv = {
    get: (k: string) => (map.has(k) ? structuredClone(map.get(k)) : undefined),
    put: (k: string, v: unknown) => void map.set(k, structuredClone(v)),
    delete: (k: string) => map.delete(k),
    list: ({ prefix }: { prefix: string }) => [...map].filter(([k]) => k.startsWith(prefix)).sort(([a], [b]) => (a < b ? -1 : 1)),
  };
  const sql = { exec: () => ({ one: () => ({ s: null, seq: 1 }), toArray: () => [] }) };
  return { storage: { kv, sql, getAlarm: async () => null, setAlarm: async () => {}, deleteAlarm: async () => {} }, exports: {} };
}

const sessions = new Map<string, any>();
for (const id of [SESSION, OTHER]) {
  const s = new AgentSession(memoryCtx() as never, {} as never);
  s.create({ id, owner: id === SESSION ? "user-bob" : "user-carol", name: id === SESSION ? "nom" : "carol's", origin: ORIGIN, url: url(id) });
  sessions.set(id, s);
}

// The device grant's store (oauth-clients.ts), as small as the routes need: one code, waiting, then decided.
const devices = new Map<string, { userCode: string; ask: { client: string; resource: string; deviceName?: string }; until: number; made?: unknown; denied?: boolean }>();
/** A stub as a Durable Object's is over RPC: every call answers a promise. */
const rpc = (o: any) => new Proxy(o, { get: (t, k) => (typeof t[k] === "function" ? async (...a: unknown[]) => t[k](...a) : t[k]) });
const exports = {
  AgentSession: { getByName: (id: string) => (sessions.has(id) ? rpc(sessions.get(id)) : { view: async () => null }) },
  Workspace: { getByName: () => ({ noteFileAgent: async () => {} }) },
  Directory: { getByName: () => ({ memberNow: async () => true, membershipAt: async () => Date.now() }) },
  OAuthClients: {
    getByName: () => ({
      registered: async (id: string) => (id === "dcr_client" ? { client_id: id, client_name: "Claude Code", redirect_uris: ["http://localhost/callback"], grant_types: ["authorization_code", "refresh_token"], kind: "dcr", native: true } : null),
      startDevice: async (hash: string, ask: { client: string; resource: string }) => (devices.set(hash, { userCode: "BCDF-GHJK", ask, until: Date.now() + 600_000 }), { userCode: "BCDF-GHJK" }),
      pendingDevice: async (code: string) => {
        for (const [hash, d] of devices) if (d.userCode === code && !d.made) return { id: hash, ask: d.ask, until: d.until };
        return null;
      },
      decideDevice: async (hash: string, made: unknown) => {
        const d = devices.get(hash);
        if (!d || d.made) return false;
        if (made) d.made = made;
        else d.denied = true;
        return true;
      },
      pollDevice: async (hash: string) => {
        const d = devices.get(hash);
        return d?.made ? { state: "approved", made: d.made } : { state: "pending" };
      },
    }),
  },
};

const pair = (await crypto.subtle.generateKey({ name: "Ed25519" }, false, ["sign", "verify"])) as CryptoKeyPair;
const keys = { signing: { kid: "test", privateKey: pair.privateKey }, verifying: { kid: "test", publicKey: pair.publicKey } };
const depsAs = (sub: string) => ({
  origin: ORIGIN,
  exports,
  keys: async () => keys,
  fetchDoc: async () => assert.fail("no client document is fetched"),
  ownHost: (h: string) => h === "appos.example.test",
  person: async () => ({ sub, handle: sub.slice(5) }),
  log: () => {},
});

/** One OAuth call, as the person `sub` (the page's calls) or from the public route (`front`: tokens and device codes). */
async function route(path: string, body: Record<string, string> | Record<string, unknown>, sub = "user-bob", front = false) {
  const form = front && path !== "/oauth/request" && path !== "/oauth/decide" && path !== "/oauth/device";
  const req = new Request(`${ORIGIN}/api/cloud${path}`, {
    method: "POST",
    headers: { "content-type": form ? "application/x-www-form-urlencoded" : "application/json", ...(front ? { [OAUTH_FRONT]: "1", "x-appos-client-ip": "203.0.113.9" } : {}) },
    body: form ? new URLSearchParams(body as Record<string, string>).toString() : JSON.stringify(body),
  });
  const res = await oauthRoute(req, path, depsAs(sub));
  assert.ok(res, path);
  return { status: res.status, body: (await res.json()) as Record<string, any> };
}

const b64url = (bytes: ArrayBuffer) => Buffer.from(bytes).toString("base64url");
const claimsOf = (jwt: string) => JSON.parse(Buffer.from(jwt.split(".")[1]!, "base64url").toString()) as Record<string, string>;

/** The consent page's flow for Claude Code on `id`, as `sub`: the code, and its tokens. */
async function consent(id: string, sub = "user-bob") {
  const verifier = "v".repeat(43);
  const challenge = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  const query = new URLSearchParams({ response_type: "code", client_id: "dcr_client", redirect_uri: "http://localhost:4123/callback", code_challenge: challenge, code_challenge_method: "S256", resource: url(id), state: "s1" });
  const asked = await route("/oauth/request", { query: `?${query}` }, sub);
  if (asked.status !== 200) return { asked };
  const decided = await route("/oauth/decide", { request: asked.body.request, allow: true }, sub);
  const code = new URL(decided.body.redirect).searchParams.get("code")!;
  const token = await route("/oauth/token", { grant_type: "authorization_code", code, client_id: "dcr_client", redirect_uri: "http://localhost:4123/callback", code_verifier: verifier, resource: url(id) }, sub, true);
  return { asked, token };
}

test("consent: the session's owner allows Claude Code, and its token is for that session alone", async () => {
  const { asked, token } = await consent(SESSION);
  assert.equal(asked.body.session, true);
  assert.equal(asked.body.file.name, "nom");
  assert.equal(token!.status, 200, JSON.stringify(token!.body));
  const c = claimsOf(token!.body.access_token);
  assert.equal(c.aud, url(SESSION));
  assert.equal(c.app, "agent-session");
  assert.equal(c.lw, SESSION);
  assert.equal(token!.body.expires_in, 3600);
  assert.ok(sessionTokenFits(c as never, SESSION, ORIGIN));
  // The session lists the agent.
  assert.deepEqual(sessions.get(SESSION).view("user-bob").agents.map((a: { name: string }) => a.name), ["Claude Code"]);
});

test("consent: someone else's session is refused, the same as one that isn't there", async () => {
  const { asked } = await consent(SESSION, "user-mallory");
  assert.equal(asked.status, 400);
  assert.equal(asked.body.error, "invalid_target");
});

test("refresh tokens rotate, and a spent one presented again ends the grant", async () => {
  const { token } = await consent(SESSION);
  const first = token!.body.refresh_token as string;
  const next = await route("/oauth/token", { grant_type: "refresh_token", refresh_token: first, client_id: "dcr_client" }, "user-bob", true);
  assert.equal(next.status, 200, JSON.stringify(next.body));
  assert.notEqual(next.body.refresh_token, first);
  const reused = await route("/oauth/token", { grant_type: "refresh_token", refresh_token: first, client_id: "dcr_client" }, "user-bob", true);
  assert.equal(reused.body.error, "invalid_grant");
  // The grant is gone: the token that was good is refused too.
  const after = await route("/oauth/token", { grant_type: "refresh_token", refresh_token: next.body.refresh_token, client_id: "dcr_client" }, "user-bob", true);
  assert.equal(after.body.error, "invalid_grant");
});

test("device grant: appOS's CLI asks for the session, its owner approves on the device page, the CLI gets tokens", async () => {
  const started = await route("/oauth/device_authorization", { client_id: "appos-cli", resource: url(SESSION), device_name: "nom's Mac" }, "user-bob", true);
  assert.equal(started.status, 200, JSON.stringify(started.body));
  const pending = await route("/oauth/token", { grant_type: "urn:ietf:params:oauth:grant-type:device_code", device_code: started.body.device_code, client_id: "appos-cli" }, "user-bob", true);
  assert.equal(pending.body.error, "authorization_pending");
  const page = await route("/oauth/device", { user_code: started.body.user_code });
  assert.equal(page.status, 200, JSON.stringify(page.body));
  assert.equal(page.body.session, true);
  assert.equal(page.body.device, "nom's Mac");
  const allowed = await route("/oauth/decide", { request: page.body.request, allow: true });
  assert.deepEqual(allowed.body, { allowed: true });
  const got = await route("/oauth/token", { grant_type: "urn:ietf:params:oauth:grant-type:device_code", device_code: started.body.device_code, client_id: "appos-cli" }, "user-bob", true);
  assert.equal(got.status, 200, JSON.stringify(got.body));
  assert.equal(claimsOf(got.body.access_token).aud, url(SESSION));
});

test("a token for one session never reaches another", async () => {
  const { token } = await consent(SESSION);
  const c = claimsOf(token!.body.access_token);
  assert.equal(sessionTokenFits(c as never, OTHER, ORIGIN), false);
  // A file's token (its app a DID) is no session's either.
  assert.equal(sessionTokenFits({ ...c, app: "did:web:notes.example" } as never, SESSION, ORIGIN), false);
  // And the other session refuses the grant behind it: it isn't one of its own.
  const res: Response = await sessions.get(OTHER).fetch(
    new Request(url(OTHER), { method: "POST", headers: { "x-appos-session-call": JSON.stringify({ user: c.sub, grant: c.gid, client: c.client_id, exp: Number(c.exp) }) }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) }),
  );
  assert.equal(res.status, 401);
  assert.equal(res.headers.get("x-appos-agent-refused"), "1");
  // While its own session answers it.
  const own: Response = await sessions.get(SESSION).fetch(
    new Request(url(SESSION), { method: "POST", headers: { "x-appos-session-call": JSON.stringify({ user: c.sub, grant: c.gid, client: c.client_id, exp: Number(c.exp) }) }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) }),
  );
  assert.equal(own.status, 200);
});

test("the appos CLI's MCP client (packages/appos-cli mcp-app.ts) connects, lists the session's tools and calls one", async () => {
  const { token } = await consent(SESSION);
  const c = claimsOf(token!.body.access_token);
  // The session's MCP server over HTTP, with the grant AppEntry would have checked.
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const ch of req) chunks.push(ch as Buffer);
    const headers = new Headers();
    for (const k of ["content-type", "accept", "mcp-protocol-version"]) if (req.headers[k]) headers.set(k, String(req.headers[k]));
    headers.set("x-appos-session-call", JSON.stringify({ user: c.sub, grant: c.gid, client: c.client_id, exp: Number(c.exp) }));
    const answer: Response = await sessions.get(SESSION).fetch(new Request(url(SESSION), { method: req.method, headers, ...(req.method === "POST" ? { body: Buffer.concat(chunks) } : {}) }));
    res.writeHead(answer.status, Object.fromEntries(answer.headers));
    if (req.method === "GET") return res.end();
    res.end(Buffer.from(await answer.arrayBuffer()));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address() as { port: number };
  const { Client, StreamableHTTPClientTransport } = await import(`${import.meta.dirname}/../../packages/appos-cli/node_modules/@modelcontextprotocol/client/dist/index.mjs`);
  // As mcp-app.ts connectOnce makes it.
  const client = new Client({ name: "appos-cli", version: "test" }, { versionNegotiation: { mode: "auto" } });
  try {
    await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`), { requestInit: { headers: { authorization: `Bearer ${token!.body.access_token}` } } }));
    const { tools } = await client.listTools();
    assert.ok(tools.some((t: { name: string }) => t.name === "session.files"));
    const result = await client.callTool({ name: "session.files", arguments: {} });
    assert.deepEqual(result.structuredContent, { files: [] });
  } finally {
    await client.close().catch(() => {});
    server.close();
  }
});

test("an ended session refuses refreshes and its agents' calls", async () => {
  const { token } = await consent(SESSION);
  const c = claimsOf(token!.body.access_token);
  assert.equal(await sessions.get(SESSION).end("user-bob"), true);
  const refresh = await route("/oauth/token", { grant_type: "refresh_token", refresh_token: token!.body.refresh_token, client_id: "dcr_client" }, "user-bob", true);
  assert.equal(refresh.body.error, "invalid_grant");
  const res: Response = await sessions.get(SESSION).fetch(
    new Request(url(SESSION), { method: "POST", headers: { "x-appos-session-call": JSON.stringify({ user: c.sub, grant: c.gid, client: c.client_id, exp: Number(c.exp) }) }, body: "{}" }),
  );
  assert.equal(res.status, 401);
});
