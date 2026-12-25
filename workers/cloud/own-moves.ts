// The moves of apps made on a device before Dec 19, 2026 to a new key (AUI-1139): a did:key to a did:key, private. Nobody
// published such an app, so the public list, a public look (did-moves.ts) and the store's answers never name one, and
// the logs say only that there is one. DidMoves keeps them, in tables of their own, which the code before them
// never reads.
//
// Who brings one: the maker's browser, which holds the old key (dashboard/src/lib/device-moves.ts), signed in. There is no
// document to read: the op says it all, signed by the old key and countersigned by the new (identity.ts MoveOp.ack).
//
//   none       an op, and a build signed as the new DID       pending: held MOVE_HOLD_MS from now
//   pending    the same op                                    pending, as it was
//   pending    a newer op of the old key                      pending: held anew
//   pending    a stop                                         stopped, until one of us lifts it (scripts/key-moves.mjs)
//   pending    past its hold, the op with the new key's       committed, for good: the store has the new build
//              confirmation of now (MoveConfirm)              (AppStore.adopt), and both DIDs run on its data
//
// Nothing commits by itself: whoever has the old key may have lost the new one meanwhile, and an app on a key nobody
// holds takes no build ever again. So the browser that holds the new key says so, after the hold.
//
// Whoever copied the old key can bring one too. So the app's maker is told of every move of it while it waits, on each
// of their devices, and can stop it: any account that brought an op of the app, and the owner of its first file in the
// cloud, who made it (others have the app only from a file or a link of theirs). The people with a file of the app are
// told once it is through (Simon, Dec 22, 2026): their devices follow.
//
// `people` holds account ids: account deletion takes them out (forget).
import type { SqlStorage } from "cloudflare:workers";
import { KEY_MOVES_ON } from "../dashboard/src/lib/key-moves-on";
import { releaseLess } from "../dashboard/src/lib/swbn/release";
import { parseDid, verifyMoveConfirm, verifyMoveOp, type MoveOp } from "../dashboard/src/lib/swbn/identity";
import { releaseOf, type Deployed } from "./deploy";
import { appStore, keptDid, setAside } from "./did-alias";
import type { DidMove, MoveState } from "./did-moves";
import { MOVE_HOLD_MS } from "./move-times";
import { log } from "./worker";

/** How far ahead of the cloud's clock an op may be dated: a later one would beat every op after it. */
export const OP_AHEAD_MS = 5 * 60 * 1000;
/** How old a confirmation may be. */
const CONFIRM_MS = 5 * 60 * 1000;
/** The most moves one account has waiting. */
const WAITING = 200;

export type OwnMove = Omit<DidMove, "state" | "proof"> & { state: MoveState | "stopped" };
type Answer = OwnMove | { state: "none"; why: string };

/** Whether `did` is a did:key of this type. */
const keyOf = (did: string, type: "ed25519" | "p384") => {
  const d = parseDid(did);
  return d?.method === "key" && d.key.type === type;
};

export class OwnMoves {
  constructor(
    private sql: SqlStorage,
    private exports: any,
    /** Whether `did` is in a public move that is on or through. */
    private inPublic: (did: string) => boolean,
  ) {
    sql.exec(`CREATE TABLE IF NOT EXISTS own_moves (from_did TEXT PRIMARY KEY, to_did TEXT NOT NULL, state TEXT NOT NULL, op TEXT NOT NULL, op_at INTEGER NOT NULL, since INTEGER NOT NULL, at INTEGER NOT NULL)`);
    sql.exec(`CREATE TABLE IF NOT EXISTS own_people (from_did TEXT NOT NULL, user TEXT NOT NULL, PRIMARY KEY (from_did, user))`);
    // A did:key's cancel, kept until it is lifted (did-moves.ts has the same table: a stop holds for a move of either kind).
    sql.exec(`CREATE TABLE IF NOT EXISTS cancels (from_did TEXT PRIMARY KEY, op TEXT NOT NULL)`);
  }

  status(from: string): OwnMove | undefined {
    const r = this.sql.exec(`SELECT * FROM own_moves WHERE from_did = ?`, from).toArray()[0];
    if (!r) return undefined;
    const [since, at] = [Number(r.since), Number(r.at)];
    return { from, to: String(r.to_did), state: String(r.state) as OwnMove["state"], op: JSON.parse(String(r.op)) as MoveOp, since, checkedAt: since, at };
  }

  /** The committed ones, for the cloud's own map (did-alias.ts). */
  committed(): OwnMove[] {
    return this.#all("committed");
  }

  #all(state: OwnMove["state"]): OwnMove[] {
    return this.sql.exec(`SELECT from_did FROM own_moves WHERE state = ? ORDER BY at`, state).toArray().map((r) => this.status(String(r.from_did))!);
  }

  #stopped(did: string): boolean {
    return this.sql.exec(`SELECT 1 FROM cancels WHERE from_did = ?`, did).toArray().length > 0;
  }

  #brought(from: string, user: string): boolean {
    return this.sql.exec(`SELECT 1 FROM own_people WHERE from_did = ? AND user = ?`, from, user).toArray().length > 0;
  }

  /** Whether `user` made the app `from`, as far as the cloud can tell (the comment at the top). */
  async made(from: string, user: string): Promise<boolean> {
    return this.#brought(from, user) || (await appStore(this.exports, keptDid(from)).firstOwner()) === user;
  }

  /** The moves `user` is told of: of an app they made, wherever it stands; of one they have a file of, once it is through. `apps`: those the cloud noted for them. */
  async of(user: string, apps: string[]): Promise<OwnMove[]> {
    const noted = new Set(apps);
    const brought = new Set(this.sql.exec(`SELECT from_did FROM own_people WHERE user = ?`, user).toArray().map((r) => String(r.from_did)));
    const mine = this.sql.exec(`SELECT from_did FROM own_moves`).toArray().map((r) => String(r.from_did)).filter((did) => brought.has(did) || noted.has(did));
    const told = await Promise.all(
      mine.map(async (did) => {
        if (await this.made(did, user)) return true;
        return this.status(did)?.state === "committed" && ((await appStore(this.exports, keptDid(did)).knows(user)) as boolean);
      }),
    );
    return mine.filter((_, i) => told[i]).flatMap((did) => this.status(did) ?? []);
  }

  /** `user`'s app's op, and past its hold, the new key's confirmation (the table at the top). Throws for an op that isn't one. */
  async bring(user: string, raw: unknown, confirm?: unknown): Promise<Answer> {
    const op = await verifyMoveOp(raw);
    if (!op || !keyOf(op.did, "ed25519") || (op.to !== null && !keyOf(op.to, "p384"))) throw new Error("Not a move op of an app's old key to a new P-384 one, signed by both (did, to, key, at, sig, ack).");
    const from = op.did;
    const none = (why: string): Answer => ({ state: "none", why });
    if (op.to === null) return this.#stop(from) ?? none("Nothing of this app is moving, and nothing will.");
    const to = op.to;
    const now = Date.now();
    const known = this.status(from);
    if (known?.state === "committed") return known;
    if (known?.state === "pending" && known.op!.sig === op.sig) {
      this.#note(from, user);
      if (confirm === undefined || now < known.at) return known;
      if (!(await verifyMoveConfirm(op, confirm, now, CONFIRM_MS))) return none("The new key didn't confirm the move just now.");
      // Only while it is on: one it was turned off under waits.
      if (!KEY_MOVES_ON || !((await appStore(this.exports, keptDid(from)).adopt(to, keptDid(from))) as boolean)) return known;
      // The object took other calls meanwhile: only while this is still the move, and nobody stopped it.
      const held = this.status(from);
      if (held?.state !== "pending" || held.op!.sig !== op.sig || this.#stopped(from)) return held ?? none("The move was stopped.");
      this.sql.exec(`UPDATE own_moves SET state = 'committed', at = ? WHERE from_did = ?`, Date.now(), from);
      log("key-move-committed", {});
      return this.status(from)!;
    }
    if (!KEY_MOVES_ON) return none("Apps don't move to a new key yet.");
    if (op.at > now + OP_AHEAD_MS) return none("The op is dated ahead of now: set this device's clock.");
    const store = appStore(this.exports, keptDid(from));
    const [here, next]: [Deployed | null, Deployed | null] = await Promise.all([store.latest(from), setAside(this.exports, to).latest(to)]);
    if (!here) return none("The cloud has no build of this app.");
    if (!next || releaseLess(releaseOf(next), releaseOf(here))) return none("Send the app's newest build signed with the new key first.");
    // What follows is written from what is here now: the object took other calls while the stores answered.
    const held = this.status(from);
    if (held?.state === "committed") return held;
    if (this.#stopped(from)) return none("Its move was stopped.");
    if (this.inPublic(from) || this.inPublic(to)) return none("The app has another move.");
    if (this.sql.exec(`SELECT 1 FROM own_moves WHERE to_did = ? AND from_did != ?`, to, from).toArray().length) return none("The new key is another app's.");
    if (held && op.at <= held.op!.at) return held.op!.sig === op.sig ? held : none("A newer op of its key was brought before.");
    if (Number(this.sql.exec(`SELECT COUNT(*) AS n FROM own_moves m JOIN own_people p ON p.from_did = m.from_did WHERE p.user = ? AND m.state = 'pending'`, user).toArray()[0]!.n) >= WAITING) return none(`At most ${WAITING} apps move at once.`);
    this.sql.exec(
      `INSERT OR REPLACE INTO own_moves (from_did, to_did, state, op, op_at, since, at) VALUES (?, ?, 'pending', ?, ?, ?, ?)`,
      from, to, JSON.stringify(op), op.at, Date.now(), Date.now() + MOVE_HOLD_MS,
    );
    this.#note(from, user);
    log("key-move-pending", { again: !!held });
    return this.status(from)!;
  }

  /** `user` stops the move of the app `from`, which they made, from a device without its key. */
  async stopFor(user: string, from: string): Promise<Answer> {
    if (!keyOf(from, "ed25519") || !(await this.made(from, user))) return { state: "none", why: "Only its maker stops an app's move." };
    return this.#stop(from) ?? { state: "none", why: "Nothing of this app is moving." };
  }

  /** An op with `to: null`, checked already, came by the public way. */
  stopSigned(from: string): void {
    this.#stop(from);
  }

  /** Stops `from`'s move, and any later one, until it is lifted. A move that is through stays. */
  #stop(from: string): OwnMove | undefined {
    const row = this.status(from);
    if (row?.state === "committed") return row;
    this.sql.exec(`INSERT OR IGNORE INTO cancels (from_did, op) VALUES (?, ?)`, from, JSON.stringify({ did: from, to: null, stopped: Date.now() }));
    if (row?.state === "pending") {
      this.sql.exec(`UPDATE own_moves SET state = 'stopped', at = ? WHERE from_did = ?`, Date.now(), from);
      log("key-move-stopped", {});
    }
    return this.status(from);
  }

  /** By hand, at the maker's request (scripts/key-moves.mjs): the app `from` may move again. Its next move waits its whole time. */
  lift(from: string): boolean {
    if (this.status(from)?.state === "committed") return false;
    const was = this.#stopped(from);
    this.sql.exec(`DELETE FROM cancels WHERE from_did = ?`, from);
    this.sql.exec(`DELETE FROM own_moves WHERE from_did = ?`, from);
    if (was) log("key-move-lifted", {});
    return was;
  }

  #note(from: string, user: string): void {
    this.sql.exec(`INSERT OR IGNORE INTO own_people (from_did, user) VALUES (?, ?)`, from, user);
  }

  /** How many apps' moves name `user`'s account. */
  names(user: string): number {
    return Number(this.sql.exec(`SELECT COUNT(*) AS n FROM own_people WHERE user = ?`, user).toArray()[0]!.n);
  }

  /** Takes a deleted account out: how many moves named it. The moves stay: other people's files are in those apps. */
  forget(user: string): number {
    const n = this.names(user);
    this.sql.exec(`DELETE FROM own_people WHERE user = ?`, user);
    return n;
  }
}
