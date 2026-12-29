import { CLIENT_IP_HEADER } from "../../../packages/protocol/src/cloud-headers";
import { OAUTH_FRONT } from "../../cloud/identity/oauth/routes";
import { ipKey } from "../../cloud/ip-key";
import type { Env } from "./env";
import { isWrite, pickHeaders } from "./request";
import { gateHeaders } from "./sign-in/gates";

/** Alto's OAuth endpoints for agents (workers/cloud/identity/oauth/routes.ts), from their public paths. */
export const OAUTH_PUBLIC: Record<string, string> = {
  "/.well-known/oauth-authorization-server": "/api/cloud/oauth/metadata",
  "/oauth/token": "/api/cloud/oauth/token",
  "/oauth/register": "/api/cloud/oauth/register",
  "/oauth/revoke": "/api/cloud/oauth/revoke",
  "/oauth/device_authorization": "/api/cloud/oauth/device_authorization",
};
export const RESOURCE_METADATA = "/.well-known/oauth-protected-resource/";

/**
 * Alto as an OAuth server: its metadata, a resource's metadata (RFC 9728, the well-known path before an address),
 * and the token, registration, revocation and device authorization endpoints. No session and no cookie ever go along: an agent's
 * credentials are its own (PKCE, its refresh token). Any origin may call them (CORS), as a public client's page would.
 */
export async function oauth(request: Request, env: Env): Promise<Response> {
  if (!env.CLOUD) return Response.json({ error: "no-cloud" }, { status: 404 });
  const url = new URL(request.url);
  const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST", "Access-Control-Allow-Headers": "content-type, mcp-protocol-version", "Access-Control-Max-Age": "600" };
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  const target = url.pathname.startsWith(RESOURCE_METADATA)
    ? `/api/cloud/oauth/resource?path=${encodeURIComponent(url.pathname.slice(RESOURCE_METADATA.length - 1))}`
    : OAUTH_PUBLIC[url.pathname]!;
  const headers = pickHeaders(request, ["content-type", "content-length"]);
  const ip = request.headers.get("cf-connecting-ip") ?? "unknown";
  headers.set(CLIENT_IP_HEADER, ip);
  // The cloud serves registration, tokens and revocation only with this (workers/cloud/identity/oauth/routes.ts OAUTH_FRONT).
  headers.set(OAUTH_FRONT, "1");
  // Members only: an agent's refresh is asked again against today's list (workers/cloud/identity/oauth/routes.ts membershipNow).
  for (const [k, v] of Object.entries(gateHeaders(env))) headers.set(k, v);
  // Registration takes no sign-in: counted here, per address (an IPv6 /64), before it reaches the cloud's one store.
  // So does a device authorization (RFC 8628), which keeps a code for its person to approve.
  // Tokens and revocation take none either: a made-up token still reaches the object it names.
  const counted =
    url.pathname === "/oauth/register" || url.pathname === "/oauth/device_authorization" ? env.REGISTER_LIMIT : url.pathname === "/oauth/token" || url.pathname === "/oauth/revoke" ? env.TOKEN_LIMIT : undefined;
  if (counted && !(await counted.limit({ key: ipKey(ip) })).success) {
    return Response.json({ error: "too_many_requests", error_description: "Too many requests from here; try again in a minute." }, { status: 429, headers: { ...cors, "Retry-After": "60", "Cache-Control": "no-store" } });
  }
  const res = await env.CLOUD.fetch(new Request(new URL(target, url.origin), { method: request.method, headers, body: isWrite(request) ? request.body : undefined, redirect: "manual" }));
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(cors)) out.headers.set(k, v);
  return out;
}
