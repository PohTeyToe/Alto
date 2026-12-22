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
//   pending    a check at or after since + 72 h that reads both still pointing         -> committed
//   cancelled  watch(from) again, both pointing                                          -> pending, the 72 h from now
//   committed  for good: never checked again, nothing in the documents undoes it
//
// A did:key has no document: its move is a MoveOp its own key signed (identity.ts), which anyone may POST here
// (propose). It is held the same way, with the old side's word fixed in the op: each check reads only the new document,
// which must still name the old DID (AltoMovedFrom or alsoKnownAs). Each op posted must be newer (its `at`) than every
// op of that DID posted before, or be the same op again: so only the key's latest word can start or redirect a move,
// and a captured older op can't. Invariant: every check of a did:key's move checks its key's newest op (the newest
// table), never an older one the row still holds, and writes only while that op is still the newest after its reads;
// the row's op becomes the newest once its DID names the old one back. A change to propose or #check keeps this, or a
// pending move sticks on an old op. An op with `to: null`, signed by the same key, cancels a pending move, and is kept:
// that DID's key has said no, so no op of it starts a move again here. The ops are kept verbatim and listed with the
// committed move, for anyone to check against the did:key itself.
//
// A move of one of Alto's own apps is also written to the Alto Recovery Log (recovery-log.ts), which sets a time on it:
// `since` is that time when it is earlier than this host's first sight and the entry checks out (countedFrom). An entry
// changes nothing else: both documents are read and checked the same. When the log can't be asked, or its entry doesn't check
// out, `since` is the first sight. A move's end is written there too (#tell), tried again until it is.
//
// Every pending move is checked each hour (the alarm), and whenever anyone watches it (App info does, for the app it
// shows; a publisher can GET /api/cloud/did-moves?from=<DID>): so a document that stops pointing cancels within the hour.
// A cancel is reported (did-move-failed, which nomOS's errors read), and so is a pending move unread for UNREAD_ALERT_MS.
// One object for the host: moves are few, and the committed list is one read.
import { DurableObject, type DurableObjectState } from "cloudflare:workers";
import { canMoveFrom, canMoveTo, checkMove, movedFromDidDocument, movedToFromDidDocument, parseDid, readDidDocument, verifyMoveOp, type MoveOp } from "../dashboard/src/lib/swbn/identity";
import { countedFrom, firstPartyMove, RECOVERY_LOG_VKEY, type KnownHead, type LoggedEntry } from "./recovery-log";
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
  /** The old DID's signature for the move (identity.ts moveStatement). Every did:web move since proofs became required has one. */
  proof?: string;
  /** A did:key's move: the op its key signed (identity.ts MoveOp), verbatim. */
  op?: MoveOp;
  /** When both documents were first seen pointing, this time round, or the earlier time the Alto Recovery Log set. */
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
  ...(r.op ? { op: JSON.parse(String(r.op)) as MoveOp } : {}),
  since: Number(r.since),
  checkedAt: Number(r.checked_at),
  at: Number(r.at),
  ...(r.why ? { why: String(r.why) } : {}),
});

export class DidMoves extends DurableObject<Env> {
  /** Pending moves whose documents couldn't be read: failures in a row, when last tried, when to read again. In memory: an eviction only reads them sooner. */
  #unread = new Map<string, { failures: number; tried: number; next: number }>();
  /** Why the last check found no move to hold, for propose's answer. */
  #why = "";

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec(
      `CREATE TABLE IF NOT EXISTS moves (from_did TEXT PRIMARY KEY, to_did TEXT NOT NULL, state TEXT NOT NULL, proof TEXT, since INTEGER NOT NULL, checked_at INTEGER NOT NULL, at INTEGER NOT NULL, why TEXT)`,
    );
    if (!ctx.storage.sql.exec(`PRAGMA table_info(moves)`).toArray().some((c) => c.name === "op")) ctx.storage.sql.exec(`ALTER TABLE moves ADD COLUMN op TEXT`);
    // The end of a move the Alto Recovery Log has been told (#tell). The moves from before the log aren't told.
    if (!ctx.storage.sql.exec(`PRAGMA table_info(moves)`).toArray().some((c) => c.name === "logged")) {
      ctx.storage.sql.exec(`ALTER TABLE moves ADD COLUMN logged TEXT`);
      ctx.storage.sql.exec(`UPDATE moves SET logged = state WHERE state != 'pending'`);
    }
    // A did:key's cancel (an op with `to: null`), kept for good.
    ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS cancels (from_did TEXT PRIMARY KEY, op TEXT NOT NULL)`);
    // The newest op of each did:key posted here (taken or not): an op older than it, or as old but another, is refused,
    // and each check of that DID's move checks it (#check).
    ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS newest (from_did TEXT PRIMARY KEY, at INTEGER NOT NULL, sig TEXT NOT NULL)`);
    if (!ctx.storage.sql.exec(`PRAGMA table_info(newest)`).toArray().some((c) => c.name === "op")) ctx.storage.sql.exec(`ALTER TABLE newest ADD COLUMN op TEXT`);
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
    if (!canMoveFrom(from)) return { state: "none", why: "Only a did:web or did:key app can move." };
    const row = this.status(from);
    if (!row && parseDid(from)?.method === "key") return { state: "none", why: `No move of ${from} was posted here (a did:key moves by an op its key signs).` };
    const read = Math.max(row?.checkedAt ?? 0, this.#unread.get(from)?.tried ?? 0);
    if (row?.state === "committed" || (row && Date.now() - read < WATCH_GAP_MS && Date.now() >= read)) return row;
    return (await this.#check(from, row)) ?? { state: "none", why: `${from}'s document names no AltoMovedTo.` };
  }

  /**
   * A did:key's move op, posted (POST /api/cloud/did-moves): verified against the did:key itself, then held like any
   * move from now (the table at the top), or, with `to: null`, the end of its pending move. An op older than one of the
   * same DID posted before isn't taken. Throws a why for an op that isn't one.
   */
  async propose(raw: unknown): Promise<DidMove | { state: "none"; why: string }> {
    const op = await verifyMoveOp(raw);
    // Nor one to another did:key: an app made on a device moves there alone (dashboard/src/lib/device-moves.ts), and its
    // DIDs, which nobody published, never come into the public list.
    if (!op || (op.to !== null && !canMoveTo(op.to))) throw new Error("Not a did:key's move op signed by its key (did, to, key, at, sig), to a DID with a document.");
    const from = op.did;
    const row = this.status(from);
    if (row?.state === "committed") return row;
    const sql = this.ctx.storage.sql;
    if (op.to === null) {
      sql.exec(`INSERT OR REPLACE INTO cancels (from_did, op) VALUES (?, ?)`, from, JSON.stringify(op));
      if (row?.state !== "pending") return row ?? { state: "none", why: `${from}'s key cancelled any move of it.` };
      const now = Date.now();
      sql.exec(`UPDATE moves SET state = 'cancelled', checked_at = ?, at = ?, why = ? WHERE from_did = ?`, now, now, "its key signed a cancel", from);
      this.#unread.delete(from);
      log("did-move-failed", { from, to: row.to, message: `${from}'s move to ${row.to} was cancelled: its key signed a cancel` });
      return this.status(from)!;
    }
    const newest = sql.exec(`SELECT at, sig FROM newest WHERE from_did = ?`, from).toArray()[0];
    if (newest?.sig !== op.sig) {
      if (newest && op.at <= Number(newest.at)) return { state: "none", why: `${from}'s move to ${op.to} wasn't taken: an op of its key as new or newer (${new Date(Number(newest.at)).toISOString()}) was posted here before.` };
      sql.exec(`INSERT OR REPLACE INTO newest (from_did, at, sig, op) VALUES (?, ?, ?, ?)`, from, op.at, op.sig, JSON.stringify(op));
    }
    // The same op again, read within the minute: what was found then.
    if (row && row.to === op.to && row.op?.sig === op.sig && Date.now() - row.checkedAt < WATCH_GAP_MS && Date.now() >= row.checkedAt) return row;
    const after = await this.#check(from, row, op);
    return after?.to === op.to && after.state !== "cancelled" ? after : { state: "none", why: `${from}'s move to ${op.to} wasn't taken: ${this.#why}.` };
  }

  /** The hourly re-read of every pending move. */
  async alarm(): Promise<void> {
    const pending = this.ctx.storage.sql.exec(`SELECT * FROM moves WHERE state = 'pending'`).toArray().map(asMove);
    for (const move of pending) await this.#check(move.from, move).catch((e) => log("did-move-check-error", { from: move.from, error: e instanceof Error ? e.message.slice(0, 200) : String(e) }));
    for (const move of this.#untold()) await this.#tell(move);
    await this.#schedule();
  }

  /** The ended moves the Alto Recovery Log takes and hasn't been told of. */
  #untold(): DidMove[] {
    if (!RECOVERY_LOG_VKEY) return [];
    const rows = this.ctx.storage.sql.exec(`SELECT * FROM moves WHERE state != 'pending' AND logged IS NOT state`).toArray().map(asMove);
    return rows.filter((m) => firstPartyMove(m.from, m.to));
  }

  /** Tells the Alto Recovery Log that `move` ended. Whether it knows now; the alarm tries again when it doesn't. */
  async #tell(move: DidMove): Promise<boolean> {
    try {
      await this.ctx.exports.RecoveryLog.getByName("log").note(move.state, move.from, move.to, move.at);
      this.ctx.storage.sql.exec(`UPDATE moves SET logged = state WHERE from_did = ? AND state = ? AND at = ?`, move.from, move.state, move.at);
      return true;
    } catch (e) {
      log("recovery-log-failed", { from: move.from, message: `the log wasn't told: ${e instanceof Error ? e.message.slice(0, 200) : String(e)}` });
      return false;
    }
  }

  /**
   * The time the Alto Recovery Log set on `from`'s move to `to`, both documents just read and pointing: its entry,
   * written now if there is none, checked here (countedFrom). Undefined for a move it doesn't take, or when it can't be asked or its
   * answer doesn't check out.
   */
  async #loggedAt(from: string, to: string): Promise<number | undefined> {
    if (!RECOVERY_LOG_VKEY || !firstPartyMove(from, to)) return undefined;
    // A cancel it wasn't told of yet goes first, or the cancelled move's entry would stand for this one.
    const ended = this.#untold().find((m) => m.from === from);
    if (ended && !(await this.#tell(ended))) return undefined;
    try {
      const kv = this.ctx.storage.kv;
      const known = kv.get<KnownHead>("log-head");
      const got: LoggedEntry = await this.ctx.exports.RecoveryLog.getByName("log").pending(from, to, known?.size ?? 0);
      const { time, head } = await countedFrom(from, to, got, known);
      if (head.size > (kv.get<KnownHead>("log-head")?.size ?? -1)) kv.put("log-head", head);
      return time;
    } catch (e) {
      log("recovery-log-failed", { from, to, message: `its entry doesn't count: ${e instanceof Error ? e.message.slice(0, 200) : String(e)}` });
      return undefined;
    }
  }

  /** The newest op of the did:key `from` posted here (propose), taken or not. */
  #newest(from: string): { sig: string; op?: MoveOp } | undefined {
    const r = this.ctx.storage.sql.exec(`SELECT sig, op FROM newest WHERE from_did = ?`, from).toArray()[0];
    return r && { sig: String(r.sig), ...(r.op ? { op: JSON.parse(String(r.op)) as MoveOp } : {}) };
  }

  /**
   * Reads the documents and writes what follows (the table at the top). A did:key's move is checked by its key's newest
   * op: `posted`, just verified, else the newest posted here, so a newer op that wasn't taken yet (its document
   * unread, say) replaces the held one as soon as it checks out.
   */
  async #check(from: string, row: DidMove | null, posted?: MoveOp): Promise<DidMove | null> {
    const now = Date.now();
    const fetcher = didFetcher(this.env, this.ctx.exports);
    const sql = this.ctx.storage.sql;
    const op = posted ?? this.#newest(from)?.op ?? row?.op;
    let target: string | undefined;
    let checked: Awaited<ReturnType<typeof checkMove>> | { ok: true; proof?: undefined };
    if (parseDid(from)?.method === "key") {
      target = op?.to ?? undefined;
      checked = !target
        ? { ok: false, why: `${from} has no move op here` }
        : sql.exec(`SELECT 1 FROM cancels WHERE from_did = ?`, from).toArray().length
          ? { ok: false, why: `${from}'s key signed a cancel` }
          : await namesBack(from, target, fetcher);
    } else {
      const old = await readDidDocument(from, fetcher);
      const to = old.doc === undefined ? undefined : movedToFromDidDocument(old.doc, from)?.to;
      target = to ?? row?.to;
      checked = target ? await checkMove(from, target, fetcher) : { ok: false as const, why: `${from}'s document names no AltoMovedTo` };
    }
    const loggedAt = checked.ok && target ? await this.#loggedAt(from, target) : undefined;
    // The object took other calls while the documents were read: what follows is written from what is here now, and a
    // did:key's op counts only while it is still its key's newest and no cancel came (propose's checks, made again). A
    // newer op is checked in its place, so the move always comes to the key's newest word.
    // And a move cancelled meanwhile starts over: the time the log set on it no longer counts.
    const before = row;
    row = this.status(from);
    if (row?.state === "committed") return row;
    const over = row?.state === "cancelled" && row.at !== before?.at;
    if (op && parseDid(from)?.method === "key") {
      if (sql.exec(`SELECT 1 FROM cancels WHERE from_did = ?`, from).toArray().length) {
        this.#why = "its key signed a cancel while it was checked";
        return row;
      }
      const newest = this.#newest(from);
      if (newest && newest.sig !== op.sig) {
        if (newest.op) return this.#check(from, row, newest.op);
        this.#why = "its key signed a newer op while it was checked";
        return row;
      }
    }
    // The cloud keeps one storage identity for a chain of moves (did-alias.ts), so a move may only go to a DID that is
    // in no committed move yet: no cycles, no two apps on one storage.
    const taken = target && sql.exec(`SELECT 1 FROM moves WHERE state = 'committed' AND (to_did = ? OR from_did = ?) AND from_did != ?`, target, target, from).toArray().length > 0;
    const result = taken ? { ok: false as const, why: `${target} has a move of its own already` } : checked;
    if (!result.ok) this.#why = result.why;
    if (result.ok && target) {
      this.#unread.delete(from);
      const fresh = !row || row.state !== "pending" || row.to !== target;
      const since = Math.min(fresh ? now : row!.since, (over ? undefined : loggedAt) ?? now);
      const commit = now >= since + MOVE_HOLD_MS;
      const state: MoveState = commit ? "committed" : "pending";
      const at = commit ? now : since + MOVE_HOLD_MS;
      sql.exec(
        `INSERT OR REPLACE INTO moves (from_did, to_did, state, proof, since, checked_at, at, why, op) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
        from, target, state, result.proof ?? null, since, now, at, op && op.to === target ? JSON.stringify(op) : null,
      );
      if (fresh || commit) log(commit ? "did-move-committed" : "did-move-pending", { from, to: target });
      if (commit) for (const move of this.#untold()) await this.#tell(move);
      await this.#schedule();
      return this.status(from);
    }
    if (row?.state !== "pending") return row;
    // A publisher that couldn't be asked about the move it's pending: keep it, read again soon. (One whose old document
    // was read and now names another DID has stopped pointing at this one: that cancels below.) A did:key's newest op
    // to another DID whose document couldn't be read is read again the same way: the held move can't commit meanwhile,
    // as each check reads only the newest op's DID, which becomes the move once it names this one back.
    if (!result.ok && result.unreached && (target === row.to || parseDid(from)?.method === "key")) {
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
    for (const move of this.#untold()) await this.#tell(move);
    await this.#schedule();
    return this.status(from);
  }

  /** The next re-read: in an hour, or sooner when a pending move is due to commit, an unread one to be read again, or the log to be told. */
  async #schedule(): Promise<void> {
    if (this.#untold().length) {
      const [retry, current] = [Date.now() + RETRY_MS, await this.ctx.storage.getAlarm()];
      if (current === null || current > retry) await this.ctx.storage.setAlarm(retry);
    }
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

/** A did:key's move, the op checked already: `to`'s document names `from` back now. */
async function namesBack(from: string, to: string, fetcher: (url: string) => Promise<Response>): Promise<{ ok: true } | { ok: false; why: string; unreached?: true }> {
  const next = await readDidDocument(to, fetcher);
  if (!next.reached) return { ok: false, why: `couldn't read ${to}'s document`, unreached: true };
  if (!next.doc) return { ok: false, why: `${to} has no document` };
  if (!movedFromDidDocument(next.doc, to).includes(from)) return { ok: false, why: `${to}'s document doesn't name ${from} (alsoKnownAs or AltoMovedFrom)` };
  return { ok: true };
}
