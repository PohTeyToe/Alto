// Handles: each person's unique, URL-safe name on this host, the one other people
// invite them by and the first segment of their files' paths. The id stays what the platform keys
// everything by; a handle only points at it, and can change.
//
// A person's first sign-in claims one from their email's local part ("simon@…" → "simon", then "simon-2", …), which the
// auth adapter derives (handleFrom).
//
// The Directory also keeps each person's latest sign-in membership (noteMembership): staff, email, whether it's
// verified, and their orgs. The email is kept because, while Alto is for members only, an agent's refresh has no
// sign-in, and memberNow checks the email again against today's extra members. It is never shown, sent, or reached
// from a handle. Pure over a Durable Object's SQL (one Directory for the host, worker.ts).
import type { Sql } from "./drive";
import { HANDLE_RE, HandleError, OURS, RESERVED, cleanHandle } from "../dashboard/src/lib/handles";
import { readsAsOurs } from "../dashboard/src/lib/our-names";
import { isConfirmed, isMember } from "../dashboard/store";
import type { Membership } from "./auth";

/**
 * How long a handle someone changed away from stays theirs to take back, and nobody else's: git remotes, addresses and
 * invites still name it, and whoever took it next would get them. Each one for its whole 30 days; RENAMES caps how
 * many one account holds.
 */
export const RELEASED_MS = 30 * 24 * 3600_000;

/** Handle changes one account may make in RELEASED_MS: so it holds at most this many names it gave up. */
export const RENAMES = 3;

export type Standing = "member" | "not-member" | "closed" | "unconfirmed";

export class Directory {
  constructor(private readonly sql: Sql) {
    sql.exec(`CREATE TABLE IF NOT EXISTS handles (handle TEXT PRIMARY KEY, user TEXT NOT NULL UNIQUE, created INTEGER NOT NULL)`);
    sql.exec(`CREATE TABLE IF NOT EXISTS released (handle TEXT PRIMARY KEY, user TEXT NOT NULL, until INTEGER NOT NULL)`);
    sql.exec(`CREATE TABLE IF NOT EXISTS renames (user TEXT NOT NULL, at INTEGER NOT NULL)`);
    sql.exec(`CREATE TABLE IF NOT EXISTS membership (user TEXT PRIMARY KEY, staff INTEGER NOT NULL, email TEXT, verified INTEGER NOT NULL, at INTEGER NOT NULL)`);
    // Added after the table (a JSON list of org ids, null before a sign-in kept it).
    if (!sql.exec(`SELECT name FROM pragma_table_info('membership') WHERE name = 'orgs'`).toArray().length) sql.exec(`ALTER TABLE membership ADD COLUMN orgs TEXT`);
    // Whether accounts said the account is deleted or disabled (added after the table).
    if (!sql.exec(`SELECT name FROM pragma_table_info('membership') WHERE name = 'closed'`).toArray().length) sql.exec(`ALTER TABLE membership ADD COLUMN closed INTEGER NOT NULL DEFAULT 0`);
  }

  /** Keeps what the person's latest sign-in said of their membership (auth.ts Membership); orgs left out keep the ones kept. */
  noteMembership(user: string, m: Membership, now: number): void {
    this.sql.exec(
      `INSERT INTO membership (user, staff, email, verified, at, orgs, closed) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (user) DO UPDATE SET staff = excluded.staff, email = excluded.email, verified = excluded.verified, at = excluded.at, orgs = COALESCE(excluded.orgs, membership.orgs), closed = excluded.closed`,
      user, m.staff ? 1 : 0, m.email, m.emailVerified ? 1 : 0, now, m.orgs ? JSON.stringify(m.orgs) : null, m.closed ? 1 : 0,
    );
  }

  /** When the person's kept membership was last written (a sign-in, or accounts' answer); null when none is kept. */
  membershipAt(user: string): number | null {
    const r = this.sql.exec(`SELECT at FROM membership WHERE user = ?`, user).toArray()[0];
    return r ? (r.at as number) : null;
  }

  /**
   * Whether two people share an accounts org, as their latest sign-ins named them (auth.ts Membership orgs). A share
   * between them needs no invite. Someone with no sign-in kept, or no orgs, shares none.
   */
  sameOrg(a: string, b: string): boolean {
    const orgsOf = (user: string): string[] => {
      const r = this.sql.exec(`SELECT orgs FROM membership WHERE user = ?`, user).toArray()[0];
      try {
        const v = typeof r?.orgs === "string" ? JSON.parse(r.orgs) : [];
        return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
      } catch {
        return [];
      }
    };
    const mine = new Set(orgsOf(a));
    return orgsOf(b).some((o) => mine.has(o));
  }

  /**
   * Whether the person is a member now, by their latest sign-in (or accounts' latest answer) and today's extra members: what an agent's refresh asks
   * (oauth-routes.ts membershipNow). Undefined for someone with nothing kept yet: unknown, and when accounts can't answer either,
   * the refresh is refused for now (a retryable 503) and the grant is kept.
   */
  memberNow(user: string, extraMembers: string): boolean | undefined {
    const r = this.sql.exec(`SELECT staff, email, verified FROM membership WHERE user = ?`, user).toArray()[0];
    if (!r) return undefined;
    return isMember({ staff: r.staff === 1, email: (r.email as string | null) ?? null, emailVerified: r.verified === 1 }, extraMembers);
  }

  /**
   * The person's standing, by the same: "closed" (accounts says the account is deleted or disabled), "unconfirmed" (their
   * address, store.ts isConfirmed), and with `extraMembers`, while Alto is for members only, "not-member"; else "member".
   */
  standing(user: string, extraMembers: string | null): Standing | undefined {
    const r = this.sql.exec(`SELECT staff, verified, closed FROM membership WHERE user = ?`, user).toArray()[0];
    if (!r) return undefined;
    if (r.closed === 1) return "closed";
    if (!isConfirmed({ staff: r.staff === 1, emailVerified: r.verified === 1 })) return "unconfirmed";
    return extraMembers === null || this.memberNow(user, extraMembers) ? "member" : "not-member";
  }

  /** Everyone with a handle, by id, past `after`. */
  people(after: string, limit: number): string[] {
    return this.sql.exec(`SELECT user FROM handles WHERE user > ? ORDER BY user LIMIT ?`, after, limit).toArray().map((r) => r.user as string);
  }

  /** Who a handle was released by, while it's still held for them (RELEASED_MS). */
  #heldFor(handle: string, now: number): string | null {
    this.sql.exec(`DELETE FROM released WHERE until <= ?`, now);
    return (this.sql.exec(`SELECT user FROM released WHERE handle = ?`, handle).toArray()[0]?.user as string | undefined) ?? null;
  }

  handleOf(user: string): string | null {
    return (this.sql.exec(`SELECT handle FROM handles WHERE user = ?`, user).toArray()[0]?.handle as string | undefined) ?? null;
  }

  userOf(handle: string): string | null {
    return (this.sql.exec(`SELECT user FROM handles WHERE handle = ?`, handle).toArray()[0]?.user as string | undefined) ?? null;
  }

  /** Whether `handle` reads as Alto or its makers (handles.ts OURS) and `user` isn't one of them, by their latest sign-in. */
  #notTheirs(handle: string, user: string): boolean {
    return (OURS.has(handle) || readsAsOurs(handle)) && this.memberNow(user, "") !== true;
  }

  /** The person's handle, claimed the first time from `suggested` (handleFrom of their email), then "-2", "-3", …. */
  claim(user: string, suggested: string | undefined, now: number): string {
    const had = this.handleOf(user);
    if (had) return had;
    // One that reads as Alto's has no next free one: alto-2 does too.
    const usable = suggested && HANDLE_RE.test(suggested) && !RESERVED.has(suggested) && !(readsAsOurs(suggested) && this.#notTheirs(suggested, user));
    const base = usable ? suggested : "user";
    for (let n = 1; ; n++) {
      const h = n === 1 ? base : `${base.slice(0, 32 - String(n).length - 1)}-${n}`;
      if (this.userOf(h) || this.#notTheirs(h, user)) continue;
      const held = this.#heldFor(h, now);
      if (held && held !== user) continue;
      this.sql.exec(`DELETE FROM released WHERE handle = ?`, h);
      this.sql.exec(`INSERT INTO handles (handle, user, created) VALUES (?, ?, ?)`, h, user, now);
      return h;
    }
  }

  /**
   * Changes the person's handle. Refused when someone else has it, or gave it up less than RELEASED_MS ago. The old one
   * is held for them as long, theirs to take back and nobody else's. At most RENAMES changes in RELEASED_MS: the next
   * is refused, saying when one may be made.
   */
  set(user: string, raw: unknown, now: number): string {
    const h = cleanHandle(raw);
    const holder = this.userOf(h);
    if (holder === user) return h;
    if (holder) throw new HandleError(`@${h} is taken.`, "handle-taken", 409);
    if (this.#notTheirs(h, user)) throw new HandleError(`"${h}" is reserved.`, "reserved", 409);
    const held = this.#heldFor(h, now);
    if (held && held !== user) throw new HandleError(`@${h} was someone else's until recently, and is held for them for up to ${RELEASED_MS / (24 * 3600_000)} days.`, "handle-taken", 409);
    this.sql.exec(`DELETE FROM renames WHERE at <= ?`, now - RELEASED_MS);
    const recent = this.sql.exec(`SELECT at FROM renames WHERE user = ? ORDER BY at`, user).toArray().map((r) => r.at as number);
    if (recent.length >= RENAMES) {
      const next = new Date(Math.ceil((recent[recent.length - RENAMES]! + RELEASED_MS) / 60_000) * 60_000).toISOString().slice(0, 16).replace("T", " ");
      throw new HandleError(`At most ${RENAMES} handle changes in 30 days: the next can be made from ${next} UTC.`, "handle-renames", 409);
    }
    const old = this.handleOf(user);
    this.sql.exec(`INSERT INTO renames (user, at) VALUES (?, ?)`, user, now);
    if (old) this.sql.exec(`INSERT OR REPLACE INTO released (handle, user, until) VALUES (?, ?, ?)`, old, user, now + RELEASED_MS);
    this.sql.exec(`DELETE FROM released WHERE handle = ?`, h);
    this.sql.exec(`DELETE FROM handles WHERE user = ?`, user);
    this.sql.exec(`INSERT INTO handles (handle, user, created) VALUES (?, ?, ?)`, h, user, now);
    return h;
  }
}
