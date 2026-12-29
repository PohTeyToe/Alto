import { NEW_HOST, OLD_HOST } from "../app-moves";
import { CLIENT_IP_HEADER, isPlatformHeader, isProxyHeader } from "../../../packages/protocol/src/cloud-headers";
import { FILE_KEY_HEADER } from "../src/files/livefile/protocol";
import type { Env } from "./env";
import { isWrite, pickHeaders, SOCKET_HEADERS, fromBrowser, setClientIp } from "./request";
import { toCloudApp } from "./cloud";
import { gateHeaders } from "./sign-in/gates";

/** A live file, by its link. None is made any more: /api/cloud/files itself goes to the cloud as any call, which refuses it. */
export const isFilesPath = (p: string) => p.startsWith("/api/cloud/files/");
/** An app server's secrets (workers/cloud/apps/deployment/secrets.ts): the publisher's signature is the credential, from the CLI. */
export const isSecretsPath = (p: string) => p.startsWith("/api/cloud/secrets/");
/** A webhook delivery to a LiveWorker: the path's key is the credential, from the sending service. */
export const isHookPath = (p: string) => p.startsWith("/api/cloud/hook/");
/** An Agentbase host's own calls (workers/cloud/agents/sessions/agentbase.ts): its socket and its sessions' logs, on the host's token. */
export const isAgentbasePath = (p: string) => p.startsWith("/api/cloud/agentbase/");
/** A build uploaded to the App Store (workers/dashboard/store-uploads.ts): its signature is the credential. */
export const isStoreUploadPath = (p: string) => p.startsWith("/api/cloud/store/");

/**
 * POST /api/cloud/hook/<DID>/<LiveWorker id>/<key>: a webhook delivery to a LiveWorker that asked for its URL
 * (env.alto.webhookUrl()). No session, no cookies, and never from a page: a
 * request with an Origin or fetch metadata is refused, so a site can't post to it through someone's browser.
 * The sender's own headers go along (its signature); the LiveWorker checks them.
 */
export async function hook(request: Request, env: Env): Promise<Response> {
  if (!env.CLOUD) return Response.json({ error: "no-cloud" }, { status: 404 });
  if (request.method !== "POST") return Response.json({ error: "method" }, { status: 405 });
  if (fromBrowser(request, false)) return Response.json({ error: "browser" }, { status: 403 });
  const headers = new Headers();
  for (const [k, v] of request.headers) {
    const name = k.toLowerCase();
    if (name === "cookie" || name === "authorization" || isPlatformHeader(name) || isProxyHeader(name) || name === "host") continue;
    headers.set(k, v);
  }
  return env.CLOUD.fetch(new Request(request.url, { method: "POST", headers, body: request.body, redirect: "manual" }));
}

/**
 * Mint's public files (workers/cloud/apps/publishing/mint.ts): its apps' DID documents and feeds, and its stores' catalogs, at
 * /mint/<store>[/<app>]/<file>. What programs fetch (the sandbox resolves the DIDs), so no sign-in and no members-only.
 * Only on the host their DIDs name: nothing of a person's is served under alto-os.com, which leads there.
 */
export async function mintFile(request: Request, env: Env): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") return new Response("Not found\n", { status: 404 });
  if (!env.CLOUD) return Response.json({ error: "no-cloud" }, { status: 404 });
  const url = new URL(request.url);
  if (url.hostname === NEW_HOST) return new Response(null, { status: 301, headers: { Location: `https://${OLD_HOST}${url.pathname}`, "Access-Control-Allow-Origin": "*" } });
  return env.CLOUD.fetch(new Request(new URL(`/api/cloud${url.pathname}`, url), { method: request.method, redirect: "manual" }));
}

/**
 * /api/cloud/agentbase/*: an Agentbase host's daemon (workers/cloud/agents/sessions/agentbase.ts), on its own token, never a page's: no
 * session and no cookie go along, and a request with an Origin, fetch metadata or a cookie is refused. Its WebSocket's
 * handshake and the tailer's chunk headers pass on.
 */
export async function agentbase(request: Request, env: Env): Promise<Response> {
  if (!env.CLOUD) return Response.json({ error: "no-cloud" }, { status: 404 });
  if (fromBrowser(request)) {
    return Response.json({ error: "browser", message: "This route is for the hosts that run agents." }, { status: 403, headers: { "Cache-Control": "no-store" } });
  }
  const headers = pickHeaders(request, ["authorization", "content-type", "content-length", "offset", "prefix-digest", "complete", "restart", ...SOCKET_HEADERS]);
  // The cloud checks the host's owner is still a member where its token reaches past the host's own routes.
  for (const [k, v] of Object.entries(gateHeaders(env))) headers.set(k, v);
  return env.CLOUD.fetch(new Request(request.url, { method: request.method, headers, body: isWrite(request) ? request.body : undefined, redirect: "manual" }));
}

/**
 * /api/cloud/cli/*: for a CLI signed in by device login (aui.json
 * "deviceLogin": /api/auth/device/*). Never for a browser: any Origin, fetch
 * metadata or cookie on the request refuses it, so a page can't turn the
 * person's session into a CLI token or use one.
 *
 *   POST /api/cloud/cli/token { app | url }   the CLI's accounts access token
 *     (a bearer) for an app token marked via: "cli"; the cloud verifies it.
 *   /api/cloud/cli/relay[/<id>/pull|ack|later] a personal host's side of the webhook relay (workers/cloud/agents/relay/relay.ts)
 *   /api/cloud/cli/drive                       the person's file tree (workers/cloud/files/drive/tree.ts), as /api/cloud/drive
 *   GET /api/cloud/cli/path?p=<address>        the file a short address names, as /api/cloud/path
 *   /api/cloud/cli/mint/*                       Mint (workers/cloud/apps/publishing/mint.ts), as the person
 *   /api/cloud/cli/admin/*                      an Alto admin's: prepares a change they confirm in the browser (workers/cloud/identity/accounts/admin-changes.ts)
 *   POST /api/cloud/cli/agentbase/hosts         agentbase login: the person's machine as an Agentbase host (workers/cloud/agents/sessions/agentbase.ts)
 *   /api/cloud/cli/app/<DID>/<rest>            the app's backend, as
 *     /api/cloud/app/v1/<rest> with that app token as the bearer. So one URL
 *     names a LiveWorker for a CLI: …/cli/app/<DID>/actor/<id>, and its routes
 *     sit under it. The DID in the path only says which token to ask for;
 *     the token decides which app is reached. Without a bearer: 401. The open
 *     web reaches a file at its address instead (gitAddress).
 *
 * With ALTO_MEMBERS_ONLY the cloud answers a sign-in that isn't a member's with 403 not-a-member, so no new app
 * token is made for one (an app token lasts an hour).
 */
export async function cli(request: Request, env: Env): Promise<Response> {
  const noStore = { "Cache-Control": "no-store" };
  const url = new URL(request.url);
  const h = request.headers;
  if (fromBrowser(request)) {
    return Response.json({ error: "browser", message: "This route is for CLIs signed in by device login." }, { status: 403, headers: noStore });
  }
  const auth = h.get("authorization");
  // A device login's token: `Bearer`, or `DPoP` with its proof (`dpop`) when the login is bound to a key, which the
  // cloud holds it to (workers/cloud/identity/auth/auth.ts verifyRequest): both go on as they came.
  const device = /^(Bearer|DPoP) /.test(auth ?? "");
  const dpop = h.get("dpop");
  const write = isWrite(request);
  const app = /^\/api\/cloud\/cli\/app\/([^/]+)\/(.+)$/.exec(url.pathname);
  if (app) {
    if (!env.CLOUD_APP) return Response.json({ error: "no-cloud" }, { status: 404 });
    if (!auth?.startsWith("Bearer ")) return Response.json({ error: "signed-out", message: "Send the app token as a bearer." }, { status: 401, headers: noStore });
    const target = new URL(`/v1/${app[2]}${url.search}`, "https://alto-cloud.internal");
    const headers = new Headers(h);
    setClientIp(headers, request);
    return toCloudApp(env.CLOUD_APP, new Request(target, { method: request.method, headers, body: write ? request.body : undefined, redirect: "manual" }));
  }
  if (!env.CLOUD) return Response.json({ error: "no-cloud" }, { status: 404 });
  // The webhook relay's host side (workers/cloud/agents/relay/relay.ts), the person's file tree (workers/cloud/files/drive/tree.ts), a file's address
  // ("File paths") and Mint: the owner's accounts token, as on the token route.
  if (/^\/api\/cloud\/cli\/(relay|drive|path|mint|agents|agentbase|admin)(\/|$)/.test(url.pathname)) {
    if (!device) return Response.json({ error: "signed-out", message: "Send the device login's access token as a bearer." }, { status: 401, headers: noStore });
    const headers = new Headers({ Authorization: auth!, ...gateHeaders(env) });
    if (dpop) headers.set("dpop", dpop);
    const type = h.get("content-type");
    if (type) headers.set("content-type", type);
    return env.CLOUD.fetch(new Request(url, { method: request.method, headers, body: write ? request.body : undefined, redirect: "manual" }));
  }
  if (url.pathname !== "/api/cloud/cli/token") return Response.json({ error: "not-found" }, { status: 404, headers: noStore });
  if (request.method !== "POST") return Response.json({ error: "method" }, { status: 405, headers: noStore });
  if (!device) {
    return Response.json({ error: "signed-out", message: "Send the device login's access token as a bearer." }, { status: 401, headers: noStore });
  }
  const headers = pickHeaders(request, ["content-type", "content-length"]);
  headers.set("Authorization", auth!);
  if (dpop) headers.set("dpop", dpop);
  for (const [k, v] of Object.entries(gateHeaders(env))) headers.set(k, v);
  return env.CLOUD.fetch(new Request(url, { method: "POST", headers, body: request.body, redirect: "manual" }));
}

/**
 * A file's address and what is under it, for programs:
 * /<handle>/<folders>/<name>[/<path>], to the cloud's AppEntry as /v1/at/<that path>. An agent with an Alto token
 * for it reaches the file's fetch() as its person; git's routes reach a file its owner opened to the web; anything
 * else gets the 401 that names Alto's OAuth server. No session and no cookie go along, and never from a page: an
 * Origin, fetch metadata or a cookie refuses it before the address is looked at. WebSockets pass through.
 */
export async function address(request: Request, env: Env): Promise<Response> {
  if (!env.CLOUD_APP) return Response.json({ error: "no-cloud" }, { status: 404 });
  if (fromBrowser(request)) {
    return Response.json({ error: "browser", message: "Programs reach this address with a token; browsers open the file at it." }, { status: 403, headers: { "Cache-Control": "no-store" } });
  }
  const url = new URL(request.url);
  const headers = new Headers();
  for (const [k, v] of request.headers) if (!isPlatformHeader(k)) headers.set(k, v);
  const target = new URL(`/v1/at${url.pathname}${url.search}`, "https://alto-cloud.internal");
  return toCloudApp(env.CLOUD_APP, new Request(target, { method: request.method, headers, body: isWrite(request) ? request.body : undefined, redirect: "manual" }));
}

/**
 * /agents/<id>/mcp: an agent session's MCP server, to the cloud's AppEntry as /v1/agents/<id>/mcp. As a file's address:
 * no session and no cookie go along, and never from a page; the agent's token is checked there.
 */
export async function sessionMcp(request: Request, env: Env): Promise<Response> {
  if (!env.CLOUD_APP) return Response.json({ error: "no-cloud" }, { status: 404 });
  if (fromBrowser(request)) {
    return Response.json({ error: "browser", message: "Agents reach an agent session with a token; open it in Alto's Settings, under Agents." }, { status: 403, headers: { "Cache-Control": "no-store" } });
  }
  const url = new URL(request.url);
  const headers = new Headers();
  for (const [k, v] of request.headers) if (!isPlatformHeader(k)) headers.set(k, v);
  const target = new URL(`/v1${url.pathname}${url.search}`, "https://alto-cloud.internal");
  return toCloudApp(env.CLOUD_APP, new Request(target, { method: request.method, headers, body: isWrite(request) ? request.body : undefined, redirect: "manual" }));
}

/**
 * /api/cloud/files/* (live files, workers/cloud/files/live/livefile.ts): no sign-in and no
 * cookies. The link's key is the credential, so the person's session never
 * goes along. Only this origin's page may write or connect (another site
 * can't use the cloud as its storage).
 */
export async function files(request: Request, env: Env): Promise<Response> {
  if (!env.CLOUD) return Response.json({ error: "no-cloud" }, { status: 404 });
  const url = new URL(request.url);
  const origin = request.headers.get("origin");
  const site = request.headers.get("sec-fetch-site");
  const upgrade = request.headers.get("upgrade")?.toLowerCase() === "websocket";
  const write = isWrite(request);
  if ((origin !== null && origin !== url.origin) || (site !== null && site !== "same-origin") || ((write || upgrade) && origin === null)) {
    return Response.json({ error: "cross-origin" }, { status: 403, headers: { "Cache-Control": "no-store" } });
  }
  const headers = pickHeaders(request, ["content-type", "content-length", FILE_KEY_HEADER, ...SOCKET_HEADERS]);
  return env.CLOUD.fetch(new Request(url, { method: request.method, headers, body: write ? request.body : undefined, redirect: "manual" }));
}

/**
 * /api/cloud/secrets/<did> (`alto secrets`): no session and no cookies go
 * along; the body is signed with the app's key, which the cloud checks.
 */
export async function secrets(request: Request, env: Env): Promise<Response> {
  if (!env.CLOUD) return Response.json({ error: "no-cloud" }, { status: 404 });
  if (request.method !== "POST") return Response.json({ error: "method" }, { status: 405 });
  const headers = pickHeaders(request, ["content-type", "content-length"]);
  // The cloud counts uploads per network: they come with no sign-in.
  headers.set(CLIENT_IP_HEADER, request.headers.get("cf-connecting-ip") ?? "unknown");
  return env.CLOUD.fetch(new Request(request.url, { method: "POST", headers, body: request.body, redirect: "manual" }));
}
