// App identity. Every app is its own DID, carried as the signed bundle's
// webBundleId. This file says which DIDs are valid, which origin label each
// one runs on, and which keys may sign for it.
//
// DIDs
//   did:key:z6Mk…               an Ed25519 key (multicodec 0xed01, base58btc).
//                               Needs no network: only that key may sign.
//                               Apps made on this device and anonymous apps.
//   did:web:<host>[:<path>…]    keys from https://<host>/.well-known/did.json
//                               (no path) or https://<host>/<path…>/did.json.
//                               %3A in <host> is a port.
//   did:plc:<24 base32>         keys from https://plc.directory/<did>.
//   The keys allowed to sign are the Ed25519 and P-256 verification methods
//   the DID document lists now (Multikey publicKeyMultibase or JWK).
//
// Origin labels (the first DNS label of the sandbox origin)
//   label = lowercase base32 (RFC 4648, no padding) of SHA-256(UTF-8 of the
//           full DID), first 32 characters (160 bits). One rule for every
//           method; origin = https://<label>.apps.auiusercontent.com.
//   The sandbox checks labelForId(bundle DID) === its own label, nothing
//   else. Labels that are not app identities must contain a hyphen (for
//   example dev-<random>), so they can never equal a hash label.
import {
  base32,
  formatKey,
  parseJwk,
  parseMultikey,
  sha256,
  toMultikey,
  type PublicKey,
} from "./keys";

export type DidMethod = "key" | "web" | "plc";

export type AppIdentity =
  | { method: "key"; id: string; key: PublicKey }
  | { method: "web"; id: string; host: string; path: string[]; url: string }
  | { method: "plc"; id: string; url: string };

const DNS_LABEL = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;
const PATH_SEGMENT = /^(?:[A-Za-z0-9._~-]|%[0-9A-Fa-f]{2})+$/;
const PLC = /^did:plc:[a-z2-7]{24}$/;

/** True for a public hostname: 2+ lowercase DNS labels, not an IP. */
export function isPublicHostname(host: string): boolean {
  if (host.length > 253) return false;
  const labels = host.split(".");
  return (
    labels.length >= 2 &&
    labels.every((l) => DNS_LABEL.test(l)) &&
    !/^[0-9]+$/.test(labels[labels.length - 1])
  );
}

/** The did:key for an Ed25519 public key. */
export function didKeyFor(raw: Uint8Array): string {
  return `did:key:${toMultikey({ type: "ed25519", raw })}`;
}

function parseDidWeb(id: string): AppIdentity | undefined {
  const parts = id.slice("did:web:".length).split(":");
  const host = parts[0].replace(/%3A/gi, ":");
  if (host !== host.toLowerCase()) return undefined;
  const [hostname, port, ...extra] = host.split(":");
  if (extra.length || !isPublicHostname(hostname)) return undefined;
  if (port !== undefined && !(/^[1-9][0-9]{0,4}$/.test(port) && Number(port) <= 65535)) return undefined;
  const path = parts.slice(1);
  if (path.some((s) => !PATH_SEGMENT.test(s) || s === "." || s === "..")) return undefined;
  const url = `https://${host}/${path.length ? `${path.join("/")}/did.json` : ".well-known/did.json"}`;
  return { method: "web", id, host, path, url };
}

/** Parses a DID this sandbox can run, or returns undefined. */
export function parseDid(id: unknown): AppIdentity | undefined {
  if (typeof id !== "string" || id.length > 2048) return undefined;
  if (id.startsWith("did:key:")) {
    const key = parseMultikey(id.slice("did:key:".length));
    if (key?.type !== "ed25519" || didKeyFor(key.raw) !== id) return undefined;
    return { method: "key", id, key };
  }
  if (id.startsWith("did:web:")) return parseDidWeb(id);
  if (PLC.test(id)) return { method: "plc", id, url: `https://plc.directory/${id}` };
  return undefined;
}

/** Characters of base32 in a label: 160 bits of SHA-256. */
export const LABEL_CHARS = 32;
const APP_LABEL = new RegExp(`^[a-z2-7]{${LABEL_CHARS}}$`);

/** The origin label a DID runs on. */
export async function labelForId(id: string): Promise<string> {
  if (!parseDid(id)) throw new Error(`Not a supported DID: ${id}`);
  return base32(await sha256(new TextEncoder().encode(id))).slice(0, LABEL_CHARS);
}

/** True if a label can belong to an app identity (no hyphen, 32 base32). */
export function isAppLabel(label: string): boolean {
  return APP_LABEL.test(label);
}

// --- DID documents

/**
 * The keys a DID document lets sign: Ed25519 and P-256 verification methods
 * (Multikey publicKeyMultibase, or publicKeyJwk), listed in
 * verificationMethod or embedded in assertionMethod. Other key types, such
 * as the secp256k1 atproto key of most did:plc accounts, are skipped.
 */
export function keysFromDidDocument(doc: unknown, did: string): string[] {
  const d = doc as { id?: unknown; verificationMethod?: unknown; assertionMethod?: unknown } | null;
  if (!d || typeof d !== "object" || d.id !== did) return [];
  const methods = [
    ...(Array.isArray(d.verificationMethod) ? d.verificationMethod : []),
    ...(Array.isArray(d.assertionMethod) ? d.assertionMethod.filter((m) => m && typeof m === "object") : []),
  ] as { publicKeyMultibase?: unknown; publicKeyJwk?: unknown; controller?: unknown }[];
  const keys = methods
    .filter((m) => m && typeof m === "object" && (m.controller === undefined || m.controller === did))
    .map((m) => parseMultikey(m.publicKeyMultibase) ?? parseJwk(m.publicKeyJwk))
    .filter((k): k is PublicKey => !!k)
    .map(formatKey);
  return [...new Set(keys)].slice(0, 16);
}

/** The atproto handle a did:plc document claims (not verified). */
export function claimedHandle(doc: unknown): string | undefined {
  const aka = (doc as { alsoKnownAs?: unknown } | null)?.alsoKnownAs;
  const first = Array.isArray(aka) ? aka.find((a) => typeof a === "string" && a.startsWith("at://")) : undefined;
  return first?.slice(5);
}

export interface PublisherKeys {
  keys: string[];
  /** Where the keys came from, e.g. the did.json URL. */
  sources: string[];
  /** False when the publisher could not be asked (offline, down). */
  reached: boolean;
}

/** Answers "which keys may sign for this DID right now?" for one method. */
export interface KeyResolver {
  resolveAllowedKeys(
    identity: AppIdentity,
    fetcher?: (url: string) => Promise<Response>,
  ): Promise<PublisherKeys>;
}

/**
 * Resolves did:web and did:plc documents through the sandbox's same-origin
 * proxy, GET /__appos/did?id=<did> (see sandbox/api.ts).
 */
export const didDocumentResolver: KeyResolver = {
  async resolveAllowedKeys(identity, fetcher = (u) => fetch(u)) {
    const source = identity.method === "key" ? identity.id : identity.url;
    try {
      const res = await fetcher(`/__appos/did?id=${encodeURIComponent(identity.id)}`);
      // 5xx: the publisher could not be asked. 4xx (no document) is an answer.
      if (res.status >= 500) return { keys: [], sources: [], reached: false };
      if (!res.ok) return { keys: [], sources: [], reached: true };
      const keys = keysFromDidDocument(await res.json(), identity.id);
      return { keys, sources: keys.length ? [source] : [], reached: true };
    } catch {
      return { keys: [], sources: [], reached: false };
    }
  },
};

/** did:key needs no network: the DID is the key. */
export const didKeyResolver: KeyResolver = {
  async resolveAllowedKeys(identity) {
    if (identity.method !== "key") return { keys: [], sources: [], reached: true };
    return { keys: [formatKey(identity.key)], sources: [], reached: true };
  },
};

export const RESOLVERS: Record<DidMethod, KeyResolver> = {
  key: didKeyResolver,
  web: didDocumentResolver,
  plc: didDocumentResolver,
};

// --- The decision the sandbox makes

/** What an origin remembers about the app it holds. */
export interface VerifiedIdentity {
  id: string;
  method: DidMethod;
  /** Keys that signed the stored bundle. */
  signers: string[];
  /** Keys the DID allows now. */
  keys: string[];
  /** The key list seen at first install. */
  pinnedKeys: string[];
  /** The current key list differs from the pinned one. */
  keysChanged: boolean;
  sources: string[];
  verifiedAt: number;
  /** Verified from the cached key list because the publisher was unreachable. */
  offline?: boolean;
  /** did:plc: the handle the document claims, unverified. */
  handle?: string;
}

export class IdentityError extends Error {}

function sameSet(a: string[], b: string[]) {
  return a.length === b.length && a.every((k) => b.includes(k));
}

/**
 * Decides whether `signers` may run as the DID `id` on the origin `label`.
 * `previous` is what the origin stored last time, for pinning and offline use.
 */
export async function checkIdentity(
  id: string,
  signers: string[],
  label: string | undefined,
  {
    previous,
    fetcher,
    resolvers = RESOLVERS,
    now = Date.now(),
  }: {
    previous?: VerifiedIdentity;
    fetcher?: (url: string) => Promise<Response>;
    resolvers?: Partial<Record<DidMethod, KeyResolver>>;
    now?: number;
  } = {},
): Promise<VerifiedIdentity> {
  const did = parseDid(id);
  if (!did) throw new IdentityError(`"${id}" is not a supported DID (did:key, did:web or did:plc).`);
  if (!label) throw new IdentityError("This origin does not belong to any app.");
  const expected = await labelForId(id);
  if (expected !== label) {
    throw new IdentityError(`This bundle is signed as ${id}, which does not run on this origin (${label}).`);
  }
  const resolver = { ...RESOLVERS, ...resolvers }[did.method];
  if (!resolver) throw new IdentityError(`${did.method} DIDs are not supported yet.`);
  const prev = previous?.id === id ? previous : undefined;

  const found = await resolver.resolveAllowedKeys(did, fetcher);
  let { keys, sources } = found;
  let offline = false;
  if (!found.reached) {
    if (!prev) {
      throw new IdentityError(`Could not resolve ${id} to check who may sign it. Try again when online.`);
    }
    ({ keys, sources } = prev);
    offline = true;
  }
  if (!signers.some((s) => keys.includes(s))) {
    throw new IdentityError(
      did.method === "key"
        ? `This bundle is not signed by the key its DID (${id}) names.`
        : keys.length === 0
          ? `${id} lists no Ed25519 or P-256 keys${did.method === "web" ? ` in ${did.url}` : ""}, so nothing may sign it.`
          : `${id} does not list the key that signed this bundle (${signers.join(", ")}).`,
    );
  }
  const pinnedKeys = prev?.pinnedKeys ?? keys;
  return {
    id,
    method: did.method,
    signers,
    keys,
    pinnedKeys,
    keysChanged: !sameSet(pinnedKeys, keys),
    sources,
    verifiedAt: offline && prev ? prev.verifiedAt : now,
    ...(offline ? { offline } : {}),
  };
}

