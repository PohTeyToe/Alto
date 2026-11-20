// How a request through an app's backend handle names an instance, and the
// checks that tie it to that app. Pure functions; worker.ts wires them up.
//
// No app origin serves these paths: an app reaches its backend only through
// the appos-cloud handle (backend.fetch / backend.connect), a MessagePort to
// the appOS shell. The shell adds the app's token and sends the request to
// /api/cloud/app/* on its own origin; the dashboard worker passes it here
// (AppEntry) without cookies. A URL an app fetches never reaches a backend.
//
//   /v1/whoami                         who the token is for
//   /v1/instance/<Class>/<rest>        the caller's own instance
//   /v1/room/<Class>/<name>/<rest>     a shared room
//   /v1/actors                         GET: the caller's actors (owned or granted)
//   /v1/actors/<Class>                 POST: a new actor in the cloud
//   /v1/actor/cloud-<Class>-<key>/<rest>  an actor: the room <key> of <Class>
// <rest> is one of the platform's own calls (_members, _invite, _join, _rpc)
// or anything else, which goes to the app's fetch() as /<rest>.
import { labelForId } from "../src/lib/swbn/identity";
import { parseActorId } from "../src/lib/actors/model";
/** appOS's own hosts: backends never fetch these by URL, even when listed. */
export { isPlatformHost } from "../src/lib/swbn/identity";

/** Where the dashboard forwards handle requests: /api/cloud/app/<rest> becomes /<rest>. */
export const SHELL_APP_PREFIX = "/api/cloud/app/";
export const API_PREFIX = "/v1/";
const CLASS_RE = /^[A-Z][A-Za-z0-9_]{0,63}$/;
const ROOM_RE = /^[A-Za-z0-9_-]{1,64}$/;
const PLATFORM_CALLS = new Set(["_members", "_invite", "_join", "_rpc", "_info", "_upgrade"]);
/** The WebSocket subprotocol prefix that carries the token (browsers can't set headers on WebSockets). */
export const BEARER_PROTOCOL = "appos.bearer.";
export const APP_PROTOCOL = "appos";

export type InstanceTarget =
  | { kind: "user"; className: string; call?: string; path: string }
  | { kind: "room"; className: string; name: string; call?: string; path: string };

export type Target =
  | { kind: "whoami" }
  | { kind: "actors" }
  | { kind: "create"; className: string }
  | InstanceTarget;

/** Parses an app path; undefined if it names nothing. */
export function parseTarget(pathname: string): Target | undefined {
  if (!pathname.startsWith(API_PREFIX)) return undefined;
  const parts = pathname.slice(API_PREFIX.length).split("/");
  if (parts[0] === "whoami" && parts.length === 1) return { kind: "whoami" };
  if (parts[0] === "actors" && parts.length === 1) return { kind: "actors" };
  if (parts[0] === "actors" && parts.length === 2 && CLASS_RE.test(parts[1])) return { kind: "create", className: parts[1] };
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
  // An actor in the cloud is a room; actors on other hosts never come here.
  if (parts[0] === "actor" && parts.length >= 2) {
    const ref = parseActorId(parts[1]);
    if (!ref || ref.host !== "cloud" || !ROOM_RE.test(ref.key)) return undefined;
    const rest = restOf(2);
    return rest && { kind: "room", className: ref.name, name: ref.key, ...rest };
  }
  return undefined;
}

/** The Durable Object name of an instance. Newlines can't occur in any part. */
export function instanceName(app: string, target: InstanceTarget, user: string): string {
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
 * A handle request must come from the appOS shell itself: the token's label
 * is label(app DID), and a browser's Origin (sent on every POST, CORS and
 * WebSocket request) is one of the shell origins, never an app's.
 * Sec-Fetch-Site, when sent, must be same-origin (the shell's own page).
 */
export async function checkShell(
  request: Request,
  claims: { aud: string; lbl: string },
  shellOrigins: readonly string[],
): Promise<string> {
  const expected = await labelForId(claims.aud).catch(() => "");
  if (!expected || expected !== claims.lbl) throw new OriginError("This token's app does not run on its origin.");
  const origin = request.headers.get("origin");
  if (origin !== null && !shellOrigins.includes(origin)) throw new OriginError(`Requests from ${origin} are refused.`);
  const site = request.headers.get("sec-fetch-site");
  if (site !== null && site !== "same-origin") throw new OriginError("Only the appOS shell reaches app backends.");
  return claims.lbl;
}
