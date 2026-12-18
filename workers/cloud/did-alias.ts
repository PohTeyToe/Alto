// One storage identity for an app across its DID moves (AUI-1063). Once Alto's host commits a move (did-moves.ts),
// the new DID's backend runs on the old DID's storage: its LiveWorkers (AppRunner, named by instanceName), its store
// (AppStore: deployments, rooms, grants, home files, trash, secrets), the person's Drive entries, Inbox notes, invites
// and notices. Nothing is copied, so nothing is left behind or written twice: devices still on the old DID and devices
// that switched use the same data, through the whole rollout, and the old DID's data is the app's data from then on.
//
// storageDid maps any app DID to the root of its chain of committed moves: the DID its storage was made under, typed
// StorageDid. An app's store and its files are reached only through appStore and appRunner, which take only that
// type: a DID from outside (an app token's aud, a DID in a URL or body, a role's holder) is mapped first, and a DID read
// back from storage is one already (keptDid). scripts/pre-push.sh refuses AppStore or AppRunner named any other way. What goes back to devices
// names the app by publicDid, the newest DID of its chain. Account grants (AI, connections, notifications) stay
// with the DID the person granted them to.
//
// Until a move commits, both are the identity. The list is read from DidMoves at most every FRESH_MS per isolate (its
// committed() unsettled), and devices hear of a commit SETTLE_MS later, so every isolate maps a DID before any device
// runs it. If DidMoves can't be read and this isolate never read it, the call fails (and is retried), rather than put
// a moved app's data under the wrong name.
import type { DidMove } from "./did-moves";
import { instanceName } from "./routing";

declare const kept: unique symbol;
/**
 * A DID as the cloud names an app's storage by: storageDid's answer, or one read back from that storage (keptDid).
 * appStore and appRunner take only this, so a DID from outside can't name storage without being mapped.
 */
export type StorageDid = string & { readonly [kept]: true };

/**
 * A DID read back from a row the cloud wrote after mapping it: a runner's meta.app, a Drive row, an Inbox note or invite,
 * the DID an AppStore kept from its runners. Never a DID that came from a build, a record or a request (Deployed.did, an
 * app token, a call, a URL), which after a move may be the new DID: map those with storageDid. scripts/pre-push.sh
 * refuses keptDid on what looks like one.
 */
export const keptDid = (did: string): StorageDid => did as StorageDid;

/** The app's store (AppStore: deployments, rooms, grants, home files, trash, secrets). The one way to it. */
export function appStore(exports: any, did: StorageDid): any {
  return exports.AppStore.getByName(did);
}

/** One of the app's files (an AppRunner). The one way to it: a fresh stub each call, as toRunner takes it. */
export function appRunner(exports: any, did: StorageDid, file: { className: string; name: string }): any {
  return exports.AppRunner.getByName(instanceName(did, file));
}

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
export async function storageDid(exports: any, did: string): Promise<StorageDid> {
  if (!did.startsWith("did:")) return keptDid(did);
  return keptDid(follow((await moves(exports)).back, did));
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
