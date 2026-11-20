// Web actors (docs: 01-spec/08-web-actors.md): ids, roles and placement.
// Pure; the cloud worker, the shell and the tests share it.
//
// An actor id names its host, its class and its key: "cloud-Board-<key>".
// Class names have no "-", and hosts are lowercase letters, so the first two
// "-" split it; the key is the rest. A room from before actors, "kitchen" of
// Board, is the actor "cloud-Board-kitchen".

/** Roles the platform assigns. The app decides what each may do. */
export const ROLES = ["owner", "editor", "viewer"] as const;
export type Role = (typeof ROLES)[number];
/** Roles an owner can grant (v1: no ownership transfer). */
export type GrantRole = Exclude<Role, "owner">;

export const isRole = (r: unknown): r is Role => typeof r === "string" && (ROLES as readonly string[]).includes(r);
export const isGrantRole = (r: unknown): r is GrantRole => r === "editor" || r === "viewer";

export type Placement = "local" | "cloud" | "auto";
export const isPlacement = (p: unknown): p is Placement => p === "local" || p === "cloud" || p === "auto";

const HOST_RE = /^[a-z]{1,16}$/;
export const CLASS_RE = /^[A-Z][A-Za-z0-9_]{0,63}$/;
const KEY_RE = /^[A-Za-z0-9_-]{1,64}$/;
/** The longest id: host, class and key with their two dashes. */
export const MAX_ACTOR_ID = 16 + 1 + 64 + 1 + 64;

export interface ActorRef {
  /** The host it runs on: "cloud", "local", or another registered host. */
  host: string;
  /** The actor's class, as the manifest names it. */
  name: string;
  /** Its key on that host. */
  key: string;
}

export function actorId({ host, name, key }: ActorRef): string {
  if (!HOST_RE.test(host) || !CLASS_RE.test(name) || !KEY_RE.test(key)) throw new Error("Not a valid actor id.");
  return `${host}-${name}-${key}`;
}

export function parseActorId(id: unknown): ActorRef | undefined {
  if (typeof id !== "string" || id.length > MAX_ACTOR_ID) return undefined;
  const a = id.indexOf("-");
  const b = a < 0 ? -1 : id.indexOf("-", a + 1);
  if (b < 0) return undefined;
  const ref = { host: id.slice(0, a), name: id.slice(a + 1, b), key: id.slice(b + 1) };
  return HOST_RE.test(ref.host) && CLASS_RE.test(ref.name) && KEY_RE.test(ref.key) ? ref : undefined;
}

/** What a request to an actor carries: platform-issued, never from the app. */
export interface Claims {
  app: string;
  user: string;
  roles: Role[];
}

/**
 * Who holds what in one actor: the owner, plus grants. Rooms from before
 * roles kept a member list; every member there is an editor.
 */
export interface Grants {
  owner: string;
  grants: Record<string, GrantRole>;
}

export function grantsFrom(owner: string, stored: Record<string, GrantRole> | undefined, legacyMembers: string[] = []): Grants {
  const grants: Record<string, GrantRole> = {};
  for (const m of legacyMembers) if (m !== owner) grants[m] = "editor";
  for (const [u, r] of Object.entries(stored ?? {})) if (u !== owner && isGrantRole(r)) grants[u] = r;
  return { owner, grants };
}

/** The roles of `user`, or [] when they hold none. */
export function rolesOf(g: Grants, user: string): Role[] {
  if (user === g.owner) return ["owner"];
  const r = g.grants[user];
  return r ? [r] : [];
}

export class GrantError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

/**
 * Applies a grant by `by`: only the owner grants; role null revokes. Returns
 * the new grants, or throws GrantError.
 */
export function applyGrant(g: Grants, by: string, user: unknown, role: unknown, max = 100): Grants {
  if (by !== g.owner) throw new GrantError("forbidden", "Only the owner can change who has access.", 403);
  const who = typeof user === "string" ? user.trim() : "";
  if (!who || who.length > 200 || /\s/.test(who)) throw new GrantError("bad-user", "Send { user: <user id> }.");
  if (who === g.owner) throw new GrantError("bad-user", "The owner already has every role.");
  const grants = { ...g.grants };
  if (role === null) delete grants[who];
  else if (!isGrantRole(role)) throw new GrantError("bad-role", 'role is "editor" or "viewer".');
  else {
    if (!(who in grants) && Object.keys(grants).length >= max) throw new GrantError("quota", "This actor is full.", 429);
    grants[who] = role;
  }
  return { owner: g.owner, grants };
}

/** The hosts this device can place an actor on right now. */
export interface HostsAvailable {
  cloud: boolean;
  local: boolean;
}

export type PlacementResult = { host: "cloud" | "local" } | { error: string; message: string };

/**
 * Where a new actor runs. The app states a preference; the host decides.
 * "auto" takes the cloud when it is there (others can join), else this
 * device. With neither, the cloud, so the app gets the sign-in prompt.
 */
export function choosePlacement(requested: unknown, hosts: HostsAvailable): PlacementResult {
  const want = requested === undefined ? "auto" : requested;
  if (!isPlacement(want)) return { error: "bad-placement", message: 'placement is "local", "cloud" or "auto".' };
  if (want === "local") {
    return hosts.local
      ? { host: "local" }
      : { error: "no-local-host", message: "This device has no local actor host. Use placement \"cloud\" or \"auto\"." };
  }
  if (want === "cloud") return { host: "cloud" };
  if (hosts.cloud) return { host: "cloud" };
  return hosts.local ? { host: "local" } : { host: "cloud" };
}
