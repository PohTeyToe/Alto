// The moves the cloud tells this person alone (workers/cloud/own-moves.ts): of the apps they made, from the moment one is
// brought, and of the apps they have a file of, once one is through. Whoever copied an app's old key can bring its move
// too, so each one that waits is shown on every other device of its maker (components/KeyMoves.tsx) with a way to stop it.
import { useSyncExternalStore } from "react";
import { listApps } from "./apps";
import { cloudJson, loadAccount } from "./cloud";
import { deviceStore } from "./device-store";
import type { DidMove } from "./did-moves";
import { KEY_MOVES_ON } from "./key-moves-on";
import { getSigner } from "./signing";
import { signMoveOp, type MoveConfirm, type MoveOp } from "./swbn/identity";

const PATH = "/did-moves/own";
type Answer = DidMove | { state: "none"; why: string };

/** How long an answer is good for: a scan asks for each of its parts. */
const FRESH_MS = 30_000;
let last: { at: number; moves: Promise<DidMove[] | undefined> } | undefined;

/** Every one, wherever it stands; none signed out; undefined when the cloud didn't say. */
export function ownMoves(): Promise<DidMove[] | undefined> {
  if (!KEY_MOVES_ON) return Promise.resolve([]);
  if (last && Date.now() - last.at < FRESH_MS) return last.moves;
  const moves = read().catch(() => undefined);
  last = { at: Date.now(), moves };
  // An answer that didn't come is asked for again at once.
  void moves.then((said) => {
    if (!said && last?.moves === moves) last = undefined;
  });
  return moves;
}

async function read(): Promise<DidMove[] | undefined> {
  const account = await loadAccount();
  if (account.status === "signed-out") return [];
  if (account.status !== "signed-in") return undefined;
  const { moves } = await cloudJson<{ moves?: DidMove[] }>(PATH);
  if (!Array.isArray(moves)) return undefined;
  await show(moves);
  return moves;
}

async function post(body: object): Promise<Answer> {
  const { move } = await cloudJson<{ move: Answer }>(PATH, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } });
  last = undefined;
  // What it changed shows at once.
  void ownMoves();
  return move;
}

/** Brings an app's move to the cloud; `confirm`, once its hold is over: this browser has the new key. Where it stands, or why it wasn't taken. */
export const bringMove = (op: MoveOp, confirm?: MoveConfirm): Promise<Answer> => post({ op, ...(confirm ? { confirm } : {}) });

/** Stops the move of the app `did`, for good (one of us lifts it by hand): with its old key where this browser has it, else as its maker. */
export async function stopMove(did: string): Promise<Answer> {
  const signer = await getSigner(did);
  return post(signer ? { op: await signMoveOp(did, null, signer.sign) } : { stop: did });
}

// --- What waits, for the page

const listeners = new Set<() => void>();
let waiting: DidMove[] = [];
async function show(moves: DidMove[]): Promise<void> {
  // Those this browser began are no news to it: it does them by itself (App info says so).
  const begun = new Set((await listApps()).map((a) => a.moving?.to));
  waiting = moves.filter((m) => m.state === "pending" && !begun.has(m.to));
  for (const fn of listeners) fn();
}
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

/** Each move by when it began: held anew, it is another to see. */
export const moveId = (m: DidMove) => `${m.from} ${m.since}`;
/** The ones this device showed already. */
const seen = deviceStore<readonly string[]>("key-moves-seen", (kept) => (Array.isArray(kept) ? kept.filter((k) => typeof k === "string") : []));
export const markSeen = (moves: readonly DidMove[]) => seen.change((was) => [...new Set([...was, ...moves.map(moveId)])].slice(-200));

/** The moves of this person's apps that wait, that another browser began, and that weren't shown here yet. */
export function useNewMoves(): DidMove[] {
  const all = useSyncExternalStore(subscribe, () => waiting);
  const shown = seen.use();
  return all.filter((m) => !shown.includes(moveId(m)));
}
