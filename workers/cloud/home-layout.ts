import { stands, type By } from "./decided";
import type { Sql } from "./drive";
import { goneMark, onOwnHost } from "../dashboard/src/lib/home-icons";
// One person's Home, the same on all their devices: small records, each about one thing of one icon (where it stands,
// whether it is on Home, what it is), as the shell writes and reads them (workers/dashboard/src/lib/home-sync.ts). Of two
// writes of one record the later stands, by when the person made it (decided.ts), so a device that was offline undoes
// nothing done since.
//
// What is kept (home-icons.ts): nothing of a file or a folder on another host, whatever a device sends. And an
// icon that was removed leaves its mark alone, "s|#…", with the time, for MARK_MS: other devices are told by it, or one
// would bring it back. A device away longer takes the account's Home as it is (`whole`).
//
// Pure over a Durable Object's SQL: it is in the person's Drive (worker.ts).

export const HOME_LIMITS = {
  /** Records one Home holds, three for each icon on it. Removed ones count for nothing. */
  records: 4000,
  /** In one request. */
  writes: 500,
  key: 700,
  /** One record, as JSON. An app's has its icon. */
  value: 24 * 1024,
};

/** How long a removed icon's mark is kept, as the privacy policy says. */
export const MARK_MS = 90 * 24 * 3600_000;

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
  /** The device last read before marks that are gone by now: these are all the records there are, and its writes weren't taken. */
  whole?: true;
  /** The keys of the writes there was no room for: not kept, for the device to send again. */
  refused?: string[];
  /** It answers with marks (`sync`), which one a deploy hasn't reached yet doesn't. */
  marks?: true;
}

const GONE = "gone";
const iconOf = (k: string) => k.slice(k.indexOf("|") + 1);
/** Whether a record is about an icon, rather than all of Home ("v|sort", "arranged"). */
const ofIcon = (k: string) => /^[spa]\|/.test(k);
/** The row that holds the revision, no device's to read. */
const REV = "rev";
/** The row that holds the highest revision of a mark that is gone (forget). */
const FORGOT = "forgot";
/** Whether a record is of a file or a folder on another host, which is never kept: a shell from before Dec 24, 2026, 6 AM PT sends them. */
const elsewhere = (k: string) => ofIcon(k) && onOwnHost(iconOf(k));

export class HomeRecords {
  constructor(private readonly sql: Sql) {
    sql.exec(`CREATE TABLE IF NOT EXISTS home (k TEXT PRIMARY KEY, v TEXT NOT NULL, at INTEGER NOT NULL, device TEXT NOT NULL, clock INTEGER NOT NULL, rev INTEGER NOT NULL)`);
    sql.exec(`CREATE INDEX IF NOT EXISTS home_rev ON home (rev)`);
    if (!this.rev() || this.#row(REV)) return;
    // One from before Dec 24, 2026, 6 AM PT, which kept other hosts' files, and removed icons whole.
    for (const k of this.#pins()) if (elsewhere(k)) sql.exec(`DELETE FROM home WHERE k = ?`, k);
    for (const { k, at, rev } of sql.exec(`SELECT * FROM home WHERE k LIKE 's|%' AND v = ?`, JSON.stringify(GONE)).toArray()) this.#remove(iconOf(k as string), Number(at), Number(rev));
    // A number of its own from here on, which only goes up: past any given out while it was the highest among the rows,
    // which went back when the last of them was deleted.
    this.#setRev(this.rev() + 100_000);
  }

  rev(): number {
    return Number(this.sql.exec(`SELECT max(rev) AS rev FROM home`).toArray()[0]?.rev ?? 0);
  }
  #setRev(rev: number) {
    this.sql.exec(`INSERT OR REPLACE INTO home (k, v, at, device, clock, rev) VALUES (?, '0', 0, '', 0, ?)`, REV, rev);
  }

  /** What this keeps against its rule, for the hourly check (worker.ts scheduled): anything of other hosts' files and folders, and removed icons with more than their mark. */
  strays(): number {
    this.sql.exec(`UPDATE home SET device = '', clock = 0 WHERE k LIKE 's|#%'`);
    return this.#pins().filter(elsewhere).length + Number(this.sql.exec(`SELECT count(*) AS n FROM home WHERE k LIKE 's|%' AND k NOT LIKE 's|#%' AND v = ?`, JSON.stringify(GONE)).toArray()[0]!.n);
  }

  /**
   * Takes a device's writes and answers what changed since it last read (`since`), with what stands for each record it
   * wrote. `expect`: only while Home is at that revision (a first sync, which writes after what it read). `marks`: the
   * device knows a removed icon by its mark; a shell from before Dec 24, 2026, 6 AM PT doesn't, and isn't told of those.
   */
  sync(device: string, since: number, writes: HomeWrite[], expect: number | undefined, marks: boolean): HomeAnswer {
    const was = this.rev();
    const tells = (r: HomeRecord) => marks || !r.k.startsWith("s|#");
    // With no records there is nothing to join, whatever its number.
    if (expect !== undefined && expect !== was && this.#since(0).length) return { rev: was, records: this.#since(0).filter(tells), moved: true, ...(marks && { marks }) };
    writes = writes.filter((w) => !elsewhere(w.k));
    // Ahead of the account: its numbers went back once, and it may have missed any since. It reads the whole.
    if (since > was) since = 0;
    if (marks && since < Number(this.#row(FORGOT)?.v ?? 0)) return { rev: was, records: this.#since(0), whole: true, marks };
    const rev = was + 1;
    let room = HOME_LIMITS.records - Number(this.sql.exec(`SELECT count(*) AS n FROM home WHERE k NOT LIKE 's|#%'`).toArray()[0]!.n);
    const refused: string[] = [];
    // Whether an icon is on Home first, then what else there is of it; and of those, removals first, which make room.
    const turn = (w: HomeWrite) => (!w.k.startsWith("s|") ? 2 : w.v === GONE ? 0 : 1);
    for (const w of [...writes].sort((a, b) => turn(a) - turn(b))) {
      const mark = ofIcon(w.k) ? `s|${goneMark(iconOf(w.k))}` : undefined;
      const gone = mark ? this.#row(mark) : undefined;
      // Of a removed icon nothing else is kept; one there was no room to put back waits whole.
      if (gone && !w.k.startsWith("s|")) {
        if (refused.includes(`s|${iconOf(w.k)}`)) refused.push(w.k);
        continue;
      }
      const held = this.#row(w.k) ?? gone;
      const by: By = { device, clock: w.clock };
      // A device that has heard of a removal puts back after it. Else the later stands.
      const after = held === gone && gone && since >= Number(gone.rev);
      if (held && !after && !stands({ at: w.at, by }, { at: Number(held.at), by: { device: String(held.device), clock: Number(held.clock) } }, 0)) continue;
      if (w.k.startsWith("s|") && w.v === GONE) {
        room += this.#remove(iconOf(w.k), w.at, rev);
        continue;
      }
      if (!this.#row(w.k) && room-- <= 0) {
        room = 0;
        refused.push(w.k);
        continue;
      }
      if (gone) this.sql.exec(`DELETE FROM home WHERE k = ?`, mark);
      this.sql.exec(`INSERT OR REPLACE INTO home (k, v, at, device, clock, rev) VALUES (?, ?, ?, ?, ?, ?)`, w.k, JSON.stringify(w.v), w.at, device, w.clock, rev);
    }
    if (this.rev() === rev) this.#setRev(rev);
    const records = new Map(this.#since(since).map((r) => [r.k, r]));
    for (const { k } of writes) {
      for (const key of ofIcon(k) ? [k, `s|${goneMark(iconOf(k))}`] : [k]) {
        const r = records.has(key) ? undefined : this.#row(key);
        if (r) records.set(key, read(r));
      }
    }
    // Of a refused one what the device says stands there, until there is room: not the mark of its removal.
    for (const k of refused) for (const key of [k, `s|${goneMark(iconOf(k))}`]) records.delete(key);
    return { rev: this.rev(), records: [...records.values()].filter(tells), ...(refused.length && { refused }), ...(marks && { marks }) };
  }

  /** When the oldest mark is to go; none without one. */
  forgetAt(): number | undefined {
    const at = this.sql.exec(`SELECT min(at) AS at FROM home WHERE k LIKE 's|#%'`).toArray()[0]?.at;
    return at == null ? undefined : Number(at) + MARK_MS;
  }
  /** Deletes the marks whose time is over. */
  forget(now: number): void {
    const last = this.sql.exec(`SELECT max(rev) AS rev FROM home WHERE k LIKE 's|#%' AND at <= ?`, now - MARK_MS).toArray()[0]?.rev;
    if (last == null) return;
    this.sql.exec(`DELETE FROM home WHERE k LIKE 's|#%' AND at <= ?`, now - MARK_MS);
    this.sql.exec(`INSERT OR REPLACE INTO home (k, v, at, device, clock, rev) VALUES (?, ?, 0, '', 0, 0)`, FORGOT, String(Math.max(Number(last), Number(this.#row(FORGOT)?.v ?? 0))));
  }

  /** Forgets a removed icon but for its mark. Answers how many records went. */
  #remove(icon: string, at: number, rev: number): number {
    const of = ["s", "p", "a"].map((what) => `${what}|${icon}`);
    const had = of.filter((k) => this.#row(k)).length;
    this.sql.exec(`DELETE FROM home WHERE k IN (?, ?, ?)`, ...of);
    this.sql.exec(`INSERT OR REPLACE INTO home (k, v, at, device, clock, rev) VALUES (?, ?, ?, '', 0, ?)`, `s|${goneMark(icon)}`, JSON.stringify(GONE), at, rev);
    return had;
  }

  #pins(): string[] {
    return this.sql.exec(`SELECT k FROM home WHERE k LIKE '%|pin:%'`).toArray().map((r) => r.k as string);
  }
  #row(k: string) {
    return this.sql.exec(`SELECT k, v, at, device, clock, rev FROM home WHERE k = ?`, k).toArray()[0];
  }
  #since(rev: number): HomeRecord[] {
    return this.sql.exec(`SELECT k, v FROM home WHERE rev > ? AND k NOT IN (?, ?) ORDER BY k`, rev, REV, FORGOT).toArray().map(read);
  }
}
const read = (r: Record<string, unknown>): HomeRecord => ({ k: r.k as string, v: JSON.parse(r.v as string) });

/** What a device sends to POST /home, checked: `now` and each write's `at` on its own clock, taken as ages from the cloud's (never in the future). */
export function homeWrites(body: unknown, now: number, maxAge: number): { device: string; since: number; writes: HomeWrite[]; expect?: number; marks: boolean } | undefined {
  const b = body as { device?: unknown; since?: unknown; now?: unknown; writes?: unknown; expect?: unknown; marks?: unknown } | null;
  const whole = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) >= 0;
  if (!b || typeof b.device !== "string" || !/^[\w-]{8,64}$/.test(b.device) || !whole(b.since) || !whole(b.now) || !Array.isArray(b.writes) || b.writes.length > HOME_LIMITS.writes) return undefined;
  if (b.expect !== undefined && !whole(b.expect)) return undefined;
  const writes: HomeWrite[] = [];
  for (const w of b.writes as { k?: unknown; v?: unknown; at?: unknown }[]) {
    if (typeof w?.k !== "string" || !w.k || w.k === REV || w.k === FORGOT || w.k.startsWith("s|#") || w.k.length > HOME_LIMITS.key || w.v === undefined || !whole(w.at) || JSON.stringify(w.v).length > HOME_LIMITS.value) return undefined;
    writes.push({ k: w.k, v: w.v, clock: w.at, at: now - Math.min(Math.max(b.now - w.at, 0), maxAge) });
  }
  return { device: b.device, since: b.since, writes, marks: b.marks === true, ...(b.expect !== undefined && { expect: b.expect as number }) };
}
