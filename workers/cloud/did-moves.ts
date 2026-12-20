// Alto's host for apps that move to another DID (AUI-1063; the document entries: dashboard/src/lib/swbn/identity.ts).
// An app's DID decides its origin and who signs it, so a move would let whoever holds the old did:web host hand every
// install to another app. The host holds each move for 72 hours first, re-reading both documents, and devices follow
// only what it commits (dashboard/src/lib/did-moves.ts): they already trust the host that serves them Alto.
//
//   (none)     watch(from): both documents point at each other now, the old one with its
//              key's proof of the move (checkMove)                                     -> pending { to, since }
//   pending    a check where either doesn't, or has no document, or the proof is
//              missing or bad                                                           -> cancelled { why }
//   pending    a check where either couldn't be read (a 5xx, a timeout): that says
//              nothing about the move, so it stays, read again in 1, 2, 4 … minutes
//              (at most hourly)                                                         -> pending
//   pending    the first check at or after since + 72 h that reads both still pointing -> committed
//   cancelled  watch(from) again, both pointing                                          -> pending, the 72 h from now
//   committed  for good: never checked again, nothing in the documents undoes it
//
// Every pending move is checked each hour (the alarm), and whenever anyone watches it (App info does, for the app it
// shows; a publisher can GET /api/cloud/did-moves?from=<DID>): so a document that stops pointing cancels within the hour.
// A cancel is reported (did-move-failed, which nomOS's errors read), and so is a pending move unread for UNREAD_ALERT_MS.
// One object for the host: moves are few, and the committed list is one read.
import { DurableObject, type DurableObjectState } from "cloudflare:workers";
import { canMoveFrom, checkMove, movedToFromDidDocument, readDidDocument } from "../dashboard/src/lib/swbn/identity";
import { didFetcher, log, type Env } from "./worker";

/** How long both documents must keep pointing at each other before the move commits. */
export const MOVE_HOLD_MS = 72 * 60 * 60 * 1000;
/** How often a pending move's documents are read again. */
const CHECK_MS = 60 * 60 * 1000;
/** How long after a move commits devices are told (committed): well past the cloud's own cache of it (did-alias.ts). */
export const SETTLE_MS = 5 * 60 * 1000;
/** A watch reads the documents at most this often per DID; sooner, it answers what it last found. */
const WATCH_GAP_MS = 60 * 1000;
/** The first re-read after a document couldn't be read; each failure in a row doubles it, up to CHECK_MS. */
const RETRY_MS = 60 * 1000;
/** A pending move whose documents haven't been read for this long is reported at each failed read. */
const UNREAD_ALERT_MS = 6 * 60 * 60 * 1000;

export type MoveState = "pending" | "committed" | "cancelled";

/** One app's move, as the host knows it. */
export interface DidMove {
  from: string;
  to: string;
  state: MoveState;
  /** The old DID's signature for the move (identity.ts moveStatement). Every move since proofs became required has one. */
  proof?: string;
  /** When both documents were first seen pointing, this time round. */
  since: number;
  /** When the documents were last read. */
  checkedAt: number;
  /** Pending: when it commits, if both keep pointing. Committed: when it did. Cancelled: when it was. */
  at: number;
  /** Cancelled: why. */
  why?: string;
}

type Row = Record<string, unknown>;

const asMove = (r: Row): DidMove => ({
  from: String(r.from_did),
  to: String(r.to_did),
  state: String(r.state) as MoveState,
  ...(r.proof ? { proof: String(r.proof) } : {}),
  since: Number(r.since),
  checkedAt: Number(r.checked_at),
  at: Number(r.at),
  ...(r.why ? { why: String(r.why) } : {}),
});

export class DidMoves extends DurableObject<Env> {
  /** Pending moves whose documents couldn't be read: failures in a row, when last tried, when to read again. In memory: an eviction only reads them sooner. */
  #unread = new Map<string, { failures: number; tried: number; next: number }>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec(
      `CREATE TABLE IF NOT EXISTS moves (from_did TEXT PRIMARY KEY, to_did TEXT NOT NULL, state TEXT NOT NULL, proof TEXT, since INTEGER NOT NULL, checked_at INTEGER NOT NULL, at INTEGER NOT NULL, why TEXT)`,
    );
  }

  /**
   * Every committed move: what devices follow, the whole list, so the host never learns which apps a device has. A
   * device sees a move only SETTLE_MS after it commits (`settled`), by when every isolate of the cloud has it too
   * (did-alias.ts reads it unsettled, at most FRESH_MS old): no device runs the new DID before the cloud puts it on the
   * old one's storage.
   */
  committed(settled = true): DidMove[] {
    return this.ctx.storage.sql
      .exec(`SELECT * FROM moves WHERE state = 'committed' AND at <= ? ORDER BY at`, settled ? Date.now() - SETTLE_MS : Number.MAX_SAFE_INTEGER)
      .toArray()
      .map(asMove);
  }

  /** What the host knows of `from`'s move, without reading anything. */
  status(from: string): DidMove | null {
    const rows = this.ctx.storage.sql.exec(`SELECT * FROM moves WHERE from_did = ?`, from).toArray();
    return rows.length ? asMove(rows[0]!) : null;
  }

  /**
   * Reads `from`'s document (and the one it names) now, unless it was read in the last minute, and moves its state on.
   * "none" when there is no move to speak of: `from` names none, and the host had none for it.
   */
  async watch(from: string): Promise<DidMove | { state: "none"; why: string }> {
    if (!canMoveFrom(from)) return { state: "none", why: "Only a did:web app can move." };
    const row = this.status(from);
    const read = Math.max(row?.checkedAt ?? 0, this.#unread.get(from)?.tried ?? 0);
    if (row?.state === "committed" || (row && Date.now() - read < WATCH_GAP_MS && Date.now() >= read)) return row;
    return (await this.#check(from, row)) ?? { state: "none", why: `${from}'s document names no AltoMovedTo.` };
  }

  /** The hourly re-read of every pending move. */
  async alarm(): Promise<void> {
    const pending = this.ctx.storage.sql.exec(`SELECT * FROM moves WHERE state = 'pending'`).toArray().map(asMove);
    for (const move of pending) await this.#check(move.from, move).catch((e) => log("did-move-check-error", { from: move.from, error: e instanceof Error ? e.message.slice(0, 200) : String(e) }));
    await this.#schedule();
  }

  /** Reads the documents and writes what follows (the table at the top). */
  async #check(from: string, row: DidMove | null): Promise<DidMove | null> {
    const now = Date.now();
    const fetcher = didFetcher(this.env, this.ctx.exports);
    const old = await readDidDocument(from, fetcher);
    const to = old.doc === undefined ? undefined : movedToFromDidDocument(old.doc, from)?.to;
    const target = to ?? row?.to;
    const checked = target ? await checkMove(from, target, fetcher) : { ok: false as const, why: `${from}'s document names no AltoMovedTo` };
    const sql = this.ctx.storage.sql;
    // The cloud keeps one storage identity for a chain of moves (did-alias.ts), so a move may only go to a DID that is
    // in no committed move yet: no cycles, no two apps on one storage.
    const taken = target && sql.exec(`SELECT 1 FROM moves WHERE state = 'committed' AND (to_did = ? OR from_did = ?) AND from_did != ?`, target, target, from).toArray().length > 0;
    const result: Awaited<ReturnType<typeof checkMove>> = taken ? { ok: false as const, why: `${target} has a move of its own already` } : checked;
    if (result.ok && target) {
      this.#unread.delete(from);
      const fresh = !row || row.state !== "pending" || row.to !== target;
      const since = fresh ? now : row!.since;
      const commit = !fresh && now >= since + MOVE_HOLD_MS;
      const state: MoveState = commit ? "committed" : "pending";
      const at = commit ? now : since + MOVE_HOLD_MS;
      sql.exec(
        `INSERT OR REPLACE INTO moves (from_did, to_did, state, proof, since, checked_at, at, why) VALUES (?, ?, ?, ?, ?, ?, ?, NULL)`,
        from, target, state, result.proof, since, now, at,
      );
      if (fresh || commit) log(commit ? "did-move-committed" : "did-move-pending", { from, to: target });
      if (!commit) await this.#schedule();
      return this.status(from);
    }
    if (row?.state !== "pending") return row;
    // A publisher that couldn't be asked about the move it's pending: keep it, read again soon. (One whose old document
    // was read and now names another DID has stopped pointing at this one: that cancels below.)
    if (!result.ok && result.unreached && target === row.to) {
      const failures = (this.#unread.get(from)?.failures ?? 0) + 1;
      this.#unread.set(from, { failures, tried: now, next: now + Math.min(CHECK_MS, RETRY_MS * 2 ** (failures - 1)) });
      log(now - row.checkedAt >= UNREAD_ALERT_MS ? "did-move-unread-failed" : "did-move-unread", { from, to: row.to, message: `${result.why} (unread since ${new Date(row.checkedAt).toISOString()})`, failures });
      await this.#schedule();
      return row;
    }
    this.#unread.delete(from);
    const why = result.ok ? "" : result.why;
    sql.exec(`UPDATE moves SET state = 'cancelled', checked_at = ?, at = ?, why = ? WHERE from_did = ?`, now, now, why, from);
    log("did-move-failed", { from, to: row.to, message: `${from}'s move to ${row.to} was cancelled: ${why}` });
    return this.status(from);
  }

  /** The next re-read: in an hour, or sooner when a pending move is due to commit or an unread one to be read again. */
  async #schedule(): Promise<void> {
    const rows = this.ctx.storage.sql.exec(`SELECT MIN(at) AS due FROM moves WHERE state = 'pending'`).toArray();
    const due = rows[0]?.due;
    if (due === null || due === undefined) return;
    // A move past its time and not committed is one whose documents couldn't be read: its retry says when.
    const ahead = Number(due) > Date.now() ? Number(due) : Infinity;
    const retry = Math.min(...[...this.#unread.values()].map((u) => u.next));
    const next = Math.min(Date.now() + CHECK_MS, Math.max(Math.min(ahead, retry), Date.now() + 1000));
    const current = await this.ctx.storage.getAlarm();
    if (current === null || current > next) await this.ctx.storage.setAlarm(next);
  }
}
