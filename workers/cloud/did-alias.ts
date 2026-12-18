// One storage identity for an app across its DID moves (AUI-1063). Once Alto's host commits a move (did-moves.ts),
// the new DID's backend runs on the old DID's storage: its LiveWorkers (AppRunner, named by instanceName), its store
// (AppStore: deployments, rooms, grants, home files, trash, secrets), the person's Drive entries, Inbox notes, invites
// and notices. Nothing is copied, so nothing is left behind or written twice: devices still on the old DID and devices
// that switched use the same data, through the whole rollout, and the old DID's data is the app's data from then on.
//
// storageDid maps any app DID to the root of its chain of committed moves: the DID its storage was made under. Every
// place that turns a DID from outside (an app token's aud, a DID in a URL or body, a role's holder) into a storage
// name maps it first. Mapping is idempotent, so a DID read back from storage maps to itself. What goes back to devices
// names the app by publicDid, the newest DID of its chain. Account grants (AI, connections, notifications) stay
// with the DID the person granted them to.
//
// Until a move commits, both are the identity. The list is read from DidMoves at most every FRESH_MS per isolate (its
// committed() unsettled), and devices hear of a commit SETTLE_MS later, so every isolate maps a DID before any device
// runs it. If DidMoves can't be read and this isolate never read it, the call fails (and is retried), rather than put
// a moved app's data under the wrong name.
import type { DidMove } from "./did-moves";

/** How long an isolate trusts its read of the committed moves. */
export const FRESH_MS = 30_000;
/** The longest chain followed: moves go only to DIDs in no other move (did-moves.ts), so chains are short and acyclic. */
const MAX_HOPS = 16;

interface Known {
  at: number;
  /** A move's `to` to its `from`. */
  back: Map<string, string>;
  /** A move's `from` to its `to`. */
  forward: Map<string, string>;
}

// Only settled values live across requests (a promise from one request can't settle in another).
let known: Known | undefined;

async function moves(exports: any): Promise<Known> {
  if (known && Date.now() - known.at < FRESH_MS && Date.now() >= known.at) return known;
  try {
    const list: DidMove[] = await exports.DidMoves.getByName("all").committed(false);
    known = { at: Date.now(), back: new Map(list.map((m) => [m.to, m.from])), forward: new Map(list.map((m) => [m.from, m.to])) };
  } catch (e) {
    if (!known) throw e;
  }
  return known;
}

function follow(map: Map<string, string>, did: string): string {
  let at = did;
  for (let i = 0; i < MAX_HOPS && map.has(at); i++) at = map.get(at)!;
  return at;
}

/** The DID `did`'s app keeps its storage under: itself, unless it is a committed move's target. */
export async function storageDid(exports: any, did: string): Promise<string> {
  if (!did.startsWith("did:")) return did;
  return follow((await moves(exports)).back, did);
}

/** The newest DID of `did`'s app: itself, unless it moved. What devices are told. */
export async function publicDid(exports: any, did: string): Promise<string> {
  if (!did.startsWith("did:")) return did;
  return follow((await moves(exports)).forward, did);
}

/** Where `did`'s app moved, when it did: such a DID takes no new deployments or secrets. */
export async function movedTo(exports: any, did: string): Promise<string | undefined> {
  return (await moves(exports)).forward.get(did);
}

/** For tests: forget what this isolate read. */
export function forgetMoves(): void {
  known = undefined;
}
