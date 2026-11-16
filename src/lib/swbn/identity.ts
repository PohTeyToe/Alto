// App identity: what a signed bundle's `webBundleId` may be, which origin
// label it runs on, and who may sign it.
//
// Ids
//   Domain app   <app>.<publisher domain>, e.g. todo.simonfarshid.com.
//                Lowercase DNS name, 3+ labels. The publisher domain lists
//                the keys that may sign it (.well-known or DNSSEC TXT).
//                The app name (first label) may not be k, dev, h or plc, or
//                start with k-, dev-, h- or plc-.
//   Key app      k-<key hash>    signed by the key it names (personal apps)
//   Dev app      dev-<key hash>  the same, for the dev viewer's live builds
//   <key hash> is 32 base32 characters ([a-z2-7]) of the SHA-256 of the raw
//   public key: 160 bits.
//
// Origin labels (the first DNS label of the sandbox origin)
//   k-<hash>, dev-<hash>   the id itself
//   h-<32 base32>          a domain id whose encoding is over 63 characters:
//                          SHA-256 of the id
//   plc-…                  reserved for DID-based publishers (did:plc,
//                          did:web); no app runs on these yet
//   anything else          a domain id, reversibly encoded: "-" -> "--",
//                          then "." -> "-". todo.simonfarshid.com ->
//                          todo-simonfarshid-com
// Domain encodings never start with k-, dev-, h- or plc- because those app
// names are reserved, so the kinds can never collide.
//
// Who may sign a domain app is answered by a KeyResolver (resolveAllowedKeys).
// The domain resolver (.well-known + DNSSEC TXT) is the only one today; a DID
// resolver would plug in next to it under the plc- prefix.
import { base32, keyHash, normalizeKey, parseKey, sha256 } from "./keys";

export type AppIdentity =
  | { kind: "domain"; id: string; app: string; domain: string }
  | { kind: "key" | "dev"; id: string; hash: string };

const HASH = "[a-z2-7]{32}";
const KEY_ID = new RegExp(`^k-(${HASH})$`);
const DEV_ID = new RegExp(`^dev-(${HASH})$`);
const HASHED_LABEL = new RegExp(`^h-${HASH}$`);
const DNS_LABEL = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;
const RESERVED_APP = /^(k|dev|h|plc)(-|$)/;
/** Labels kept free for DID-based publisher ids. */
const RESERVED_LABEL = /^plc-/;

/** Classifies a webBundleId, or returns undefined if it is not a valid id. */
export function parseAppId(id: unknown): AppIdentity | undefined {
  if (typeof id !== "string") return undefined;
  const key = KEY_ID.exec(id);
  if (key) return { kind: "key", id, hash: key[1] };
  const dev = DEV_ID.exec(id);
  if (dev) return { kind: "dev", id, hash: dev[1] };
  if (id.length > 253) return undefined;
  const labels = id.split(".");
  if (labels.length < 3 || !labels.every((l) => DNS_LABEL.test(l))) return undefined;
  // The top-level domain is never all digits, so ids can't be IP addresses.
  if (/^[0-9]+$/.test(labels[labels.length - 1])) return undefined;
  if (RESERVED_APP.test(labels[0])) return undefined;
  return { kind: "domain", id, app: labels[0], domain: labels.slice(1).join(".") };
}

/** True if the string is a valid publisher hostname (2+ labels, not an IP). */
export function isPublisherDomain(domain: string): boolean {
  if (domain.length > 253) return false;
  const labels = domain.split(".");
  return (
    labels.length >= 2 &&
    labels.every((l) => DNS_LABEL.test(l)) &&
    !/^[0-9]+$/.test(labels[labels.length - 1])
  );
}

export function encodeDomainLabel(id: string): string {
  return id.replace(/-/g, "--").replace(/\./g, "-");
}

/** Reverses encodeDomainLabel. Undefined if the label is not one. */
export function decodeDomainLabel(label: string): string | undefined {
  let id = "";
  for (let i = 0; i < label.length; i++) {
    if (label[i] !== "-") id += label[i];
    else if (label[i + 1] === "-") {
      id += "-";
      i++;
    } else id += ".";
  }
  const parsed = parseAppId(id);
  if (parsed?.kind !== "domain" || encodeDomainLabel(id) !== label) return undefined;
  return id;
}

/** The origin label an id runs on. */
export async function labelForId(id: string): Promise<string> {
  const parsed = parseAppId(id);
  if (!parsed) throw new Error(`Not a valid app id: ${id}`);
  if (parsed.kind !== "domain") return id;
  const label = encodeDomainLabel(id);
  if (label.length <= 63) return label;
  return `h-${base32(await sha256(new TextEncoder().encode(id))).slice(0, 32)}`;
}

export type LabelInfo =
  | { kind: "key" | "dev" | "domain"; id: string }
  | { kind: "hashed" }
  | { kind: "reserved" };

/** What an origin label says about the app it holds. */
export function parseLabel(label: string): LabelInfo | undefined {
  if (KEY_ID.test(label)) return { kind: "key", id: label };
  if (DEV_ID.test(label)) return { kind: "dev", id: label };
  if (HASHED_LABEL.test(label)) return { kind: "hashed" };
  if (RESERVED_LABEL.test(label)) return { kind: "reserved" };
  const id = decodeDomainLabel(label);
  return id ? { kind: "domain", id } : undefined;
}

/** The key app id for a key: k-<hash>, or dev-<hash> for dev apps. */
export async function keyAppId(publicRaw: Uint8Array, kind: "key" | "dev" = "key"): Promise<string> {
  return `${kind === "dev" ? "dev" : "k"}-${await keyHash(publicRaw)}`;
}

// --- Publisher key lists

const MAX_KEYS = 16;

function dedupe(keys: (string | undefined)[]): string[] {
  return [...new Set(keys.filter((k): k is string => !!k))].slice(0, MAX_KEYS);
}

/**
 * Keys for `app` from a publisher's /.well-known/appos.json:
 *   {"apps": {"todo": {"keys": ["ed25519:<base64 or base64url>"]}}}
 * Invalid entries are skipped.
 */
export function parseWellKnown(json: unknown, app: string): string[] {
  const apps = (json as { apps?: unknown } | null)?.apps;
  if (!apps || typeof apps !== "object" || Array.isArray(apps)) return [];
  if (!Object.prototype.hasOwnProperty.call(apps, app)) return [];
  const keys = (apps as Record<string, { keys?: unknown }>)[app]?.keys;
  return Array.isArray(keys) ? dedupe(keys.map(normalizeKey)) : [];
}

/** Joins the quoted strings of a DoH TXT answer: "\"a\" \"b\"" -> "ab". */
export function txtData(data: string): string {
  const parts = [...data.matchAll(/"((?:[^"\\]|\\.)*)"/g)];
  if (parts.length === 0) return data;
  return parts
    .map((m) =>
      m[1].replace(/\\(\d{3}|.)/g, (_, c: string) =>
        c.length === 3 ? String.fromCharCode(Number(c)) : c,
      ),
    )
    .join("");
}

/**
 * Keys for `app` from one TXT record: "v=appos1; app=todo; k=ed25519:<key>".
 * `k` may repeat. Records for other apps, or without v=appos1, give none.
 */
export function parseTxtRecord(text: string, app: string): string[] {
  const fields = text
    .split(";")
    .map((f) => f.trim())
    .filter(Boolean)
    .map((f) => {
      const eq = f.indexOf("=");
      return eq < 0 ? ["", ""] : [f.slice(0, eq).trim().toLowerCase(), f.slice(eq + 1).trim()];
    });
  const get = (name: string) => fields.filter(([k]) => k === name).map(([, v]) => v);
  if (get("v")[0] !== "appos1" || get("app")[0] !== app) return [];
  return dedupe(get("k").map(normalizeKey));
}

/**
 * Keys for `app` from a DNS-over-HTTPS JSON answer for _appos.<domain> TXT.
 * Counts only when the resolver validated DNSSEC (AD: true).
 */
export function parseDnsAnswer(json: unknown, app: string): { keys: string[]; secure: boolean } {
  const answer = json as { Status?: number; AD?: boolean; Answer?: { type?: number; data?: string }[] } | null;
  const secure = answer?.Status === 0 && answer.AD === true;
  if (!secure || !Array.isArray(answer!.Answer)) return { keys: [], secure };
  const keys = answer!.Answer.filter((a) => a?.type === 16 && typeof a.data === "string").flatMap(
    (a) => parseTxtRecord(txtData(a.data!), app),
  );
  return { keys: dedupe(keys), secure };
}

export type KeySourceName = "well-known" | "dns" | (string & {});

export interface PublisherKeys {
  keys: string[];
  /** Sources that vouched for at least one key. */
  sources: KeySourceName[];
  /** False when no source answered at all (offline, or the proxy failed). */
  reached: boolean;
}

/**
 * Fetches the keys a publisher lists for an app, through the sandbox's
 * same-origin endpoints (/__appos/wellknown and /__appos/dns).
 */
export async function fetchPublisherKeys(
  identity: { app: string; domain: string },
  fetcher: (url: string) => Promise<Response> = (u) => fetch(u),
): Promise<PublisherKeys> {
  const { app, domain } = identity;
  const one = async (url: string, read: (json: unknown) => string[]) => {
    try {
      const res = await fetcher(url);
      // 5xx means the publisher could not be asked (down, timeout, bad
      // reply); 4xx, such as a missing file, is an answer.
      if (res.status >= 500) return { reached: false, keys: [] };
      if (!res.ok) return { reached: true, keys: [] };
      return { reached: true, keys: read(await res.json()) };
    } catch {
      return { reached: false, keys: [] };
    }
  };
  const [wk, dns] = await Promise.all([
    one(`/__appos/wellknown?domain=${encodeURIComponent(domain)}`, (j) => parseWellKnown(j, app)),
    one(`/__appos/dns?name=${encodeURIComponent(`_appos.${domain}`)}&type=TXT`, (j) => parseDnsAnswer(j, app).keys),
  ]);
  const sources: KeySourceName[] = [];
  if (wk.keys.length) sources.push("well-known");
  if (dns.keys.length) sources.push("dns");
  return { keys: dedupe([...wk.keys, ...dns.keys]), sources, reached: wk.reached || dns.reached };
}

/**
 * Answers "which keys may sign this app?" for one kind of publisher id.
 * Key and dev apps need none: their id is their key.
 */
export interface KeyResolver {
  resolveAllowedKeys(
    identity: Extract<AppIdentity, { kind: "domain" }>,
    fetcher?: (url: string) => Promise<Response>,
  ): Promise<PublisherKeys>;
}

/** Domain publishers: /.well-known/appos.json or a DNSSEC _appos TXT record. */
export const domainResolver: KeyResolver = {
  resolveAllowedKeys: (identity, fetcher) => fetchPublisherKeys(identity, fetcher),
};

// --- The decision the sandbox makes

/** What an origin remembers about the app it holds. */
export interface VerifiedIdentity {
  id: string;
  kind: AppIdentity["kind"];
  /** Keys that signed the stored bundle. */
  signers: string[];
  /** Keys allowed to sign: the publisher's list, or the id's own key. */
  keys: string[];
  /** The key list seen at first install. */
  pinnedKeys: string[];
  /** The current key list differs from the pinned one. */
  keysChanged: boolean;
  sources: KeySourceName[];
  verifiedAt: number;
  /** Verified from the cached key list because the publisher was unreachable. */
  offline?: boolean;
}

export class IdentityError extends Error {}

function sameSet(a: string[], b: string[]) {
  return a.length === b.length && a.every((k) => b.includes(k));
}

/**
 * Decides whether `signers` may run as `id` on the origin `label`.
 * `previous` is what the origin stored last time, for pinning and offline use.
 */
export async function checkIdentity(
  id: string,
  signers: string[],
  label: string | undefined,
  {
    previous,
    fetcher,
    resolver = domainResolver,
    now = Date.now(),
  }: {
    previous?: VerifiedIdentity;
    fetcher?: (url: string) => Promise<Response>;
    resolver?: KeyResolver;
    now?: number;
  } = {},
): Promise<VerifiedIdentity> {
  const parsed = parseAppId(id);
  if (!parsed) throw new IdentityError(`"${id}" is not a valid app id.`);
  if (!label) throw new IdentityError("This origin does not belong to any app.");
  const expected = await labelForId(id);
  if (expected !== label) {
    throw new IdentityError(`This bundle is signed as ${id}, which does not run on this origin (${label}).`);
  }
  const prev = previous?.id === id ? previous : undefined;

  if (parsed.kind !== "domain") {
    const own: string[] = [];
    for (const s of signers) {
      const key = parseKey(s);
      if (key && (await keyHash(key.raw)) === parsed.hash) own.push(s);
    }
    if (own.length === 0) {
      throw new IdentityError(`This bundle is not signed by the key its id (${id}) names.`);
    }
    return {
      id,
      kind: parsed.kind,
      signers,
      keys: own,
      pinnedKeys: own,
      keysChanged: false,
      sources: [],
      verifiedAt: now,
    };
  }

  const found = await resolver.resolveAllowedKeys(parsed, fetcher);
  let keys = found.keys;
  let sources = found.sources;
  let offline = false;
  if (!found.reached) {
    if (!prev) {
      throw new IdentityError(
        `Could not reach ${parsed.domain} to check who may sign ${id}. Try again when online.`,
      );
    }
    keys = prev.keys;
    sources = prev.sources;
    offline = true;
  }
  if (!signers.some((s) => keys.includes(s))) {
    throw new IdentityError(
      keys.length === 0
        ? `${parsed.domain} does not list any signing keys for "${parsed.app}". Publish them in https://${parsed.domain}/.well-known/appos.json or a DNSSEC-signed _appos.${parsed.domain} TXT record.`
        : `${parsed.domain} does not list the key that signed this bundle (${signers.join(", ")}).`,
    );
  }
  const pinnedKeys = prev?.pinnedKeys ?? keys;
  return {
    id,
    kind: "domain",
    signers,
    keys,
    pinnedKeys,
    keysChanged: !sameSet(pinnedKeys, keys),
    sources,
    verifiedAt: offline && prev ? prev.verifiedAt : now,
    ...(offline ? { offline } : {}),
  };
}
