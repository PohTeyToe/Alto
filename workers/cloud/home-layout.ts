import { stands, type By } from "./decided";
import type { Sql } from "./drive";
import { CLOUD, parseLiveWorkerId } from "../dashboard/src/lib/live-workers/model";
// One person's Home, the same on all their devices: small records, each about one thing of one icon (where it stands,
// whether it is on Home, what it is), as the shell writes and reads them (workers/dashboard/src/lib/home-sync.ts). The
// cloud knows none of what they say. Of two writes of one record the later stands, by when the person made it
// (decided.ts), so a device that was offline undoes nothing done since. A record is never deleted: an icon taken off
// Home is a record that says so, or an old device would bring it back.
//
// Pure over a Durable Object's SQL: it is in the person's Drive (worker.ts).

export const HOME_LIMITS = {
  /** Records one Home holds. */
  records: 4000,
  /** In one request. */
  writes: 500,
  key: 700,
  /** One record, as JSON. An app's has its icon. */
  value: 24 * 1024,
};

/** A record as devices read it. */
export interface HomeRecord {
  k: string;
  v: unknown;
}
/** One as a device writes it: `at` on the cloud's clock (shell-entry.ts), `clock` on the device's. */
export interface HomeWrite extends HomeRecord {
  at: number;
  clock: number;
}
export interface HomeAnswer {
  rev: number;
  records: HomeRecord[];
  /** `expect` wasn't the revision: nothing was written. */
  moved?: true;
}

/**
 * Whether a record is of a file or a folder on another host than this cloud (apps.ts pinKey), whose names are its
 * host's alone, as the privacy policy says: none is kept here, whatever a device sends.
 */
const elsewhere = (k: string): boolean => {
  const pin = /^\w+\|pin:(file|folder):(.*)$/s.exec(k);
  return !!pin && (pin[1] === "file" ? parseLiveWorkerId(pin[2])?.host !== CLOUD : !pin[2]!.startsWith(`${CLOUD}:`));
};

export class HomeRecords {
  constructor(private readonly sql: Sql) {
    sql.exec(`CREATE TABLE IF NOT EXISTS home (k TEXT PRIMARY KEY, v TEXT NOT NULL, at INTEGER NOT NULL, device TEXT NOT NULL, clock INTEGER NOT NULL, rev INTEGER NOT NULL)`);
    sql.exec(`CREATE INDEX IF NOT EXISTS home_rev ON home (rev)`);
    // Those kept in the first hour of Dec 24, 2026.
    for (const { k } of sql.exec(`SELECT k FROM home WHERE k LIKE '%|pin:%'`).toArray()) if (elsewhere(k as string)) sql.exec(`DELETE FROM home WHERE k = ?`, k);
  }

  rev(): number {
    return Number(this.sql.exec(`SELECT max(rev) AS rev FROM home`).toArray()[0]?.rev ?? 0);
  }

  /**
   * Takes a device's writes and answers what changed since it last read (`since`), with what stands for each record it
   * wrote. `expect`: only while Home is at that revision (a first sync, which writes after what it read).
   */
  sync(device: string, since: number, writes: HomeWrite[], expect?: number): HomeAnswer {
    const was = this.rev();
    if (expect !== undefined && expect !== was) return { rev: was, records: this.#since(0), moved: true };
    const rev = was + 1;
    let room = HOME_LIMITS.records - Number(this.sql.exec(`SELECT count(*) AS n FROM home`).toArray()[0]!.n);
    writes = writes.filter((w) => !elsewhere(w.k));
    for (const w of writes) {
      const held = this.sql.exec(`SELECT at, device, clock FROM home WHERE k = ?`, w.k).toArray()[0];
      const by: By = { device, clock: w.clock };
      if (held ? !stands({ at: w.at, by }, { at: Number(held.at), by: { device: String(held.device), clock: Number(held.clock) } }, 0) : room-- <= 0) continue;
      this.sql.exec(`INSERT OR REPLACE INTO home (k, v, at, device, clock, rev) VALUES (?, ?, ?, ?, ?, ?)`, w.k, JSON.stringify(w.v), w.at, device, w.clock, rev);
    }
    const records = new Map(this.#since(since).map((r) => [r.k, r]));
    for (const { k } of writes) {
      const r = records.has(k) ? undefined : this.sql.exec(`SELECT k, v FROM home WHERE k = ?`, k).toArray()[0];
      if (r) records.set(k, read(r));
    }
    return { rev: this.rev(), records: [...records.values()] };
  }

  #since(rev: number): HomeRecord[] {
    return this.sql.exec(`SELECT k, v FROM home WHERE rev > ? ORDER BY k`, rev).toArray().map(read);
  }
}
const read = (r: Record<string, unknown>): HomeRecord => ({ k: r.k as string, v: JSON.parse(r.v as string) });

/** What a device sends to POST /home, checked: `now` and each write's `at` on its own clock, taken as ages from the cloud's (never in the future). */
export function homeWrites(body: unknown, now: number, maxAge: number): { device: string; since: number; writes: HomeWrite[]; expect?: number } | undefined {
  const b = body as { device?: unknown; since?: unknown; now?: unknown; writes?: unknown; expect?: unknown } | null;
  const whole = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) >= 0;
  if (!b || typeof b.device !== "string" || !/^[\w-]{8,64}$/.test(b.device) || !whole(b.since) || !whole(b.now) || !Array.isArray(b.writes) || b.writes.length > HOME_LIMITS.writes) return undefined;
  if (b.expect !== undefined && !whole(b.expect)) return undefined;
  const writes: HomeWrite[] = [];
  for (const w of b.writes as { k?: unknown; v?: unknown; at?: unknown }[]) {
    if (typeof w?.k !== "string" || !w.k || w.k.length > HOME_LIMITS.key || w.v === undefined || !whole(w.at) || JSON.stringify(w.v).length > HOME_LIMITS.value) return undefined;
    writes.push({ k: w.k, v: w.v, clock: w.at, at: now - Math.min(Math.max(b.now - w.at, 0), maxAge) });
  }
  return { device: b.device, since: b.since, writes, ...(b.expect !== undefined && { expect: b.expect as number }) };
}
