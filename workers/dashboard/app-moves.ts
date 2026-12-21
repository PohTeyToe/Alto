// First-party apps' move from did:web:appos.assistant-ui.workers.dev:apps:<app> to did:web:alto-os.com:apps:<app>
// (AUI-1063, the shell's move to alto-os.com: AUI-1052). One Worker answers both hosts, so both documents come from
// public/apps/<app>/did.json, the old DID's:
//   - on alto-os.com, the new DID's (newDocument): the key Mint holds (#mint; the keys kept as files, #alto and
//     #release, aren't listed there), the same build floor, its feed at feed.json beside it, and AltoMovedFrom naming
//     the old DID;
//   - on the old host, the old DID's as it is, with AltoMovedTo and the old key's proof (app-moves.json) only once
//     ALTO_APPS_MOVED is "1" in wrangler.jsonc. That starts the host's 72 hours (workers/cloud/did-moves.ts) for every
//     app at once, and is Simon's to approve: `node scripts/app-moves.mjs flip` sets it, `dry-run` shows what it changes.
// The new feed is feed.json, not updates.json: alto-os.com/apps/<app>/updates.json is the old DID's feed for the shell
// there (the catalog names feeds relative to itself) until the catalog names the new DIDs.
import proofs from "./app-moves.json" with { type: "json" };
import didKeyOps from "./didkey-moves.json" with { type: "json" };
import { isUpdatesEntry } from "./src/lib/swbn/platform-key.ts";

export const OLD_HOST = "appos.assistant-ui.workers.dev";
export const NEW_HOST = "alto-os.com";
const OLD_DID = /^did:web:appos\.assistant-ui\.workers\.dev:apps:([a-z0-9][a-z0-9-]{0,62})$/;
const NEW_DID = /^did:web:alto-os\.com:apps:([a-z0-9][a-z0-9-]{0,62})$/;

/** The app folder an old first-party DID names. */
export const oldApp = (did: string): string | undefined => OLD_DID.exec(did)?.[1];
/** The app folder a new first-party DID names. */
export const newApp = (did: string): string | undefined => NEW_DID.exec(did)?.[1];
export const oldDid = (app: string) => `did:web:${OLD_HOST}:apps:${app}`;
export const newDid = (app: string) => `did:web:${NEW_HOST}:apps:${app}`;
/** The new DID's update feed. */
export const newFeedPath = (app: string) => `/apps/${app}/feed.json`;

/** The proof each app's old key signed (scripts/app-moves.mjs prove), by app folder. */
export const MOVE_PROOFS: Readonly<Record<string, string>> = proofs;

/** The old documents' keys kept as files (on the Mac mini, then offline): never listed on alto-os.com. */
const FILED_KEYS = ["alto", "release"];

type Doc = { id?: unknown; service?: unknown; [k: string]: unknown };
type Service = { id?: unknown; type?: unknown; serviceEndpoint?: unknown; [k: string]: unknown };
const typed = (s: Service, type: string) => (Array.isArray(s.type) ? s.type : [s.type]).includes(type);
const services = (d: Doc): Service[] => (Array.isArray(d.service) ? (d.service as Service[]).filter((s) => s && typeof s === "object") : []);

/**
 * The new DID's document, from the old DID's: every "<old>" and "<old>#…" named as the new DID's, so the keys sign
 * for it, but only Mint's (#mint) where it lists one: the old keys kept as files (#alto, #release) don't. Its updates entry (with the same floor) pointing at its own feed, no move entries of the old one's,
 * and AltoMovedFrom naming the old DID. Undefined for a document that isn't a first-party app's.
 */
export function newDocument(old: unknown): Doc | undefined {
  const d = old as Doc | null;
  const app = d && typeof d === "object" && typeof d.id === "string" ? oldApp(d.id) : undefined;
  if (!app) return undefined;
  const [from, to] = [oldDid(app), newDid(app)];
  const doc = JSON.parse(JSON.stringify(d).replaceAll(`"${from}"`, `"${to}"`).replaceAll(`"${from}#`, `"${to}#`)) as Doc;
  const methods = Array.isArray(doc.verificationMethod) ? (doc.verificationMethod as { id?: unknown }[]) : [];
  if (methods.some((m) => m?.id === `${to}#mint`)) {
    const filed = new Set(FILED_KEYS.map((k) => `${to}#${k}`));
    doc.verificationMethod = methods.filter((m) => !filed.has(m?.id as string));
    for (const rel of ["assertionMethod", "authentication", "capabilityInvocation", "capabilityDelegation"]) {
      if (Array.isArray(doc[rel])) doc[rel] = (doc[rel] as unknown[]).filter((r) => !(typeof r === "string" && filed.has(r)));
    }
  }
  doc.service = [
    ...services(doc)
      .filter((s) => !typed(s, "AltoMovedTo") && !typed(s, "AltoMovedFrom"))
      .map((s) => (isUpdatesEntry(s.type) ? { ...s, serviceEndpoint: `https://${NEW_HOST}${newFeedPath(app)}` } : s)),
    { id: `${to}#moved-from`, type: "AltoMovedFrom", serviceEndpoint: from },
  ];
  return doc;
}

/** The AltoMovedTo entry the old DID's document carries once the moves are live; undefined for an app with no proof. */
export function movedToEntry(app: string): Service | undefined {
  const proof = MOVE_PROOFS[app];
  return proof ? { id: `${oldDid(app)}#moved-to`, type: "AltoMovedTo", serviceEndpoint: newDid(app), proof } : undefined;
}

/** The old DID's document as the old host serves it: with movedToEntry when `live` (ALTO_APPS_MOVED), else as it is. */
export function oldDocument(old: unknown, live: boolean): unknown {
  const d = old as Doc | null;
  const app = d && typeof d === "object" && typeof d.id === "string" ? oldApp(d.id) : undefined;
  const entry = live && app ? movedToEntry(app) : undefined;
  return entry ? { ...d, service: [...services(d!).filter((s) => !typed(s, "AltoMovedTo")), entry] } : old;
}

// The catalog apps still on an Ed25519 did:key (Riff, Indexical, PR Summaries) move to did:web:alto-os.com:apps:<app>
// (AUI-1139). A did:key has no document, so its move is an op its key signs (identity.ts MoveOp), signed by Mint, which
// holds the old key, into didkey-moves.json (scripts/didkey-moves.mjs sign), by app folder. The old feed, the one URL
// every install polls, carries it as `migrate_to`, and the host takes it when it is posted (`didkey-moves.mjs post`):
// that starts the 72 hours. The new document, public/apps/<app>/did.json, names the old DID in alsoKnownAs.

/** Each catalog app's did:key move op, by app folder: none until they are signed (Simon's to approve). */
export const DIDKEY_MOVES: Readonly<Record<string, { did: string; to: string | null; key: string; sig: string }>> = didKeyOps;

/** The move op of the did:key `did`, for its old feed's `migrate_to`; undefined for any other app. */
export const migrateTo = (did: string) => Object.values(DIDKEY_MOVES).find((op) => op.did === did);
