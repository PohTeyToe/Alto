// How a request from an app's frame names an instance, and the checks that
// tie it to that app's origin. Pure functions; worker.ts wires them up.
//
// App paths, on the app's own origin (the sandbox worker forwards them):
//   /__appos/cloud/v1/whoami                         who the token is for
//   /__appos/cloud/v1/instance/<Class>/<rest>        the caller's own instance
//   /__appos/cloud/v1/room/<Class>/<name>/<rest>     a shared room
// <rest> is one of the platform's own calls (_members, _invite, _join, _rpc)
// or anything else, which goes to the app's fetch() as /<rest>.
import { labelForId } from "../src/lib/swbn/identity";
import { originLabel } from "../sandbox/src/config";

export const CLOUD_PREFIX = "/__appos/cloud/";
export const API_PREFIX = `${CLOUD_PREFIX}v1/`;
const CLASS_RE = /^[A-Z][A-Za-z0-9_]{0,63}$/;
const ROOM_RE = /^[A-Za-z0-9_-]{1,64}$/;
const PLATFORM_CALLS = new Set(["_members", "_invite", "_join", "_rpc", "_info", "_upgrade"]);
/** The WebSocket subprotocol prefix that carries the token (browsers can't set headers on WebSockets). */
export const BEARER_PROTOCOL = "appos.bearer.";
export const APP_PROTOCOL = "appos";

export type Target =
  | { kind: "whoami" }
  | { kind: "user"; className: string; call?: string; path: string }
  | { kind: "room"; className: string; name: string; call?: string; path: string };

/** Parses an app path; undefined if it names nothing. */
export function parseTarget(pathname: string): Target | undefined {
  if (!pathname.startsWith(API_PREFIX)) return undefined;
  const parts = pathname.slice(API_PREFIX.length).split("/");
  if (parts[0] === "whoami" && parts.length === 1) return { kind: "whoami" };
  const restOf = (from: number) => {
    const rest = parts.slice(from);
    // A first segment starting with "_" belongs to the platform.
    if (rest[0]?.startsWith("_")) {
      return rest.length === 1 && PLATFORM_CALLS.has(rest[0]) ? { call: rest[0], path: "/" } : undefined;
    }
    return { call: undefined, path: `/${rest.join("/")}` };
  };
  if (parts[0] === "instance" && parts.length >= 2 && CLASS_RE.test(parts[1])) {
    const rest = restOf(2);
    return rest && { kind: "user", className: parts[1], ...rest };
  }
  if (parts[0] === "room" && parts.length >= 3 && CLASS_RE.test(parts[1]) && ROOM_RE.test(parts[2])) {
    const rest = restOf(3);
    return rest && { kind: "room", className: parts[1], name: parts[2], ...rest };
  }
  return undefined;
}

/** The Durable Object name of an instance. Newlines can't occur in any part. */
export function instanceName(app: string, target: Exclude<Target, { kind: "whoami" }>, user: string): string {
  return target.kind === "user"
    ? ["user", app, target.className, user].join("\n")
    : ["room", app, target.className, target.name].join("\n");
}

/** The token a request carries: Authorization: Bearer, or the WebSocket subprotocol. */
export function bearerOf(request: Request): string | undefined {
  const auth = request.headers.get("authorization");
  if (auth?.startsWith("Bearer ")) return auth.slice(7).trim();
  const protocols = request.headers.get("sec-websocket-protocol");
  if (protocols) {
    for (const p of protocols.split(",").map((s) => s.trim())) {
      if (p.startsWith(BEARER_PROTOCOL)) return p.slice(BEARER_PROTOCOL.length);
    }
  }
  return undefined;
}

export class OriginError extends Error {
  code = "origin";
}

/**
 * The request must come from the app's own origin: the host it arrived on
 * is <label>.<app suffix> with label = the token's label = label(app DID),
 * and a browser's Origin (sent on every POST, CORS and WebSocket request)
 * names that same origin. Sec-Fetch-Site, when sent, must be same-origin.
 */
export async function checkOrigin(request: Request, claims: { aud: string; lbl: string }): Promise<string> {
  const url = new URL(request.url);
  const label = originLabel(url.hostname);
  if (!label) throw new OriginError("This host is not an app origin.");
  if (label !== claims.lbl) throw new OriginError("This token belongs to another app's origin.");
  const expected = await labelForId(claims.aud).catch(() => "");
  if (expected !== label) throw new OriginError("This token's app does not run on this origin.");
  const origin = request.headers.get("origin");
  if (origin !== null && origin !== url.origin) throw new OriginError(`Requests from ${origin} are refused.`);
  const site = request.headers.get("sec-fetch-site");
  if (site !== null && site !== "same-origin") throw new OriginError("Only same-origin requests are allowed.");
  return label;
}
