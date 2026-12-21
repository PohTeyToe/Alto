// The record of sign-in renewals the dashboard Worker keeps (workers/dashboard/renewal.ts): for each refresh token it has
// exchanged at accounts, the token it got (sealed with a key only the spent token derives) under the spent token's
// hash. One object for the whole host, so every isolate and every location reads the same record.
//
// A row lasts an hour. While it lasts, a spent token is answered here and accounts' theft check never sees it: a copy
// of the token gets the newer one the same way the browser would. An hour covers a retry, a dropped connection and a
// short sleep; a browser that comes back later with a spent token signs in again, and nothing else of the person's is
// signed out.
//
// It also keeps the hand-offs of installed apps' sign-ins (workers/dashboard/handoff.ts): for ten minutes, the sign-in
// an installed app started, under its OAuth state, and once the browser finished it, accounts' answer, which the app
// takes once.
import { DurableObject, type DurableObjectState } from "cloudflare:workers";

const RENEWAL_KEEP_MS = 60 * 60 * 1000;
/** Rows past this many are dropped oldest first (a row is ~200 bytes; a browser renews every ~10 minutes at most). */
const MAX_ROWS = 200_000;
/** A hand-off lasts as long as the sign-in's own flow cookie (aui-auth: ten minutes). */
const HANDOFF_KEEP_MS = 10 * 60 * 1000;
const MAX_HANDOFFS = 10_000;

export class SignInRenewals extends DurableObject {
  constructor(ctx: DurableObjectState, env: unknown) {
    super(ctx, env as never);
    ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS renewals (id TEXT PRIMARY KEY, value TEXT NOT NULL, at INTEGER NOT NULL)`);
    ctx.storage.sql.exec(`CREATE INDEX IF NOT EXISTS renewals_at ON renewals (at)`);
    ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS handoffs (id TEXT PRIMARY KEY, value TEXT NOT NULL, result TEXT, at INTEGER NOT NULL)`);
  }

  get(id: string): string | null {
    const rows = this.ctx.storage.sql.exec(`SELECT value FROM renewals WHERE id = ? AND at > ?`, id, Date.now() - RENEWAL_KEEP_MS).toArray();
    return rows.length ? String(rows[0]!.value) : null;
  }

  put(id: string, value: string): void {
    const sql = this.ctx.storage.sql;
    // The first exchange of a token is the one that counts: a racing tab's replayed answer writes the same.
    sql.exec(`INSERT OR IGNORE INTO renewals (id, value, at) VALUES (?, ?, ?)`, id, value, Date.now());
    sql.exec(`DELETE FROM renewals WHERE at <= ?`, Date.now() - RENEWAL_KEEP_MS);
    sql.exec(`DELETE FROM renewals WHERE id IN (SELECT id FROM renewals ORDER BY at DESC LIMIT -1 OFFSET ?)`, MAX_ROWS);
  }

  /** Records a hand-off the app at `id` (its OAuth state) waits on. */
  handoffStart(id: string, value: string): void {
    const sql = this.ctx.storage.sql;
    sql.exec(`DELETE FROM handoffs WHERE at <= ?`, Date.now() - HANDOFF_KEEP_MS);
    sql.exec(`DELETE FROM handoffs WHERE id IN (SELECT id FROM handoffs ORDER BY at DESC LIMIT -1 OFFSET ?)`, MAX_HANDOFFS - 1);
    sql.exec(`INSERT OR IGNORE INTO handoffs (id, value, result, at) VALUES (?, ?, NULL, ?)`, id, value, Date.now());
  }

  /** A hand-off still in time: what it was started with, and whether the browser finished it. */
  handoffRead(id: string): { value: string; done: boolean } | null {
    const row = this.ctx.storage.sql.exec(`SELECT value, result FROM handoffs WHERE id = ? AND at > ?`, id, Date.now() - HANDOFF_KEEP_MS).toArray()[0];
    return row ? { value: String(row.value), done: row.result !== null } : null;
  }

  /** The browser's answer, kept once: false when the hand-off is gone or already has one. */
  handoffFinish(id: string, result: string): boolean {
    const cursor = this.ctx.storage.sql.exec(`UPDATE handoffs SET result = ? WHERE id = ? AND result IS NULL AND at > ?`, result, id, Date.now() - HANDOFF_KEEP_MS);
    cursor.toArray();
    return cursor.rowsWritten > 0;
  }

  /** The browser's answer for the app, once: the hand-off ends with it. */
  handoffTake(id: string): string | null {
    const sql = this.ctx.storage.sql;
    const row = sql.exec(`SELECT result FROM handoffs WHERE id = ? AND result IS NOT NULL AND at > ?`, id, Date.now() - HANDOFF_KEEP_MS).toArray()[0];
    if (!row) return null;
    sql.exec(`DELETE FROM handoffs WHERE id = ?`, id);
    return String(row.result);
  }
}
