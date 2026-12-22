// Mint's rules (AUI-844): your own app store, a deployments cloud for Alto apps. No Workers imports;
// workers/cloud/mint.ts is the Durable Object that keeps a store.
//
// One app is one identity from its first deploy to production: did:web:<Mint's host>:mint:<store>:<app>. Mint holds
// the app's P-384 signing key (made inside its Durable Object, never sent anywhere) and serves its DID document, so
// the author never handles a key. Every deploy is the same app at another build:
//
//   deploy    the author's .wbn (signed or not: only its contents count) with its manifest
//             restamped: alto.did the app's, alto.build the store's next, alto.update the app's production feed.
//             Mint signs it, the cloud's AppStore verifies and keeps it, and it has its own link that opens it in Alto
//             (an install link to the build by hash: the hash is the secret).
//   promote   the production feed lists that build; every installed copy takes it on its next update check.
//   rollback  promoting an older build: Alto never installs a lower build than one it ran, so Mint restamps the older
//             build's contents as a new, higher build ("rollback of …") and promotes that.
//   unlist    the store's catalog drops the app and its feed lists nothing, so nobody new gets it. Its key and DID
//             document stay: installed copies keep running and verifying, on the build they have.
//   relist    the catalog and the feed offer it again, at production as it is then.
import { BundleBuilder, Bundle } from "wbn";
import { mintDid, SLUG } from "./mint-did";
import { toMultikey, type PublicKey } from "../dashboard/src/lib/swbn/keys";
import { manifestPath } from "../dashboard/src/lib/swbn/manifest";
import { pathOfUrl } from "../dashboard/src/lib/swbn/wbn";
import { platformFields, UPDATES_TYPE, withPlatformFields } from "../dashboard/src/lib/swbn/platform-key.ts";

/** A deployment's id: d_ and 20 base32 characters (100 random bits). */
export const DEPLOYMENT_ID = /^d_[a-z2-7]{20}$/;
/** The biggest build Mint takes: the cloud's bundle cap, less room for the signature. */
export const MAX_DEPLOY_BYTES = 30 * 1024 * 1024;
/** The note on a deployment (a commit message, "first try"). */
export const MAX_NOTE = 200;

/**
 * Alto's name and its maker's, and the marks only Alto gives, on the publisher line (workers/dashboard/src/lib/publisher.ts
 * publisherLabel): no store name is one of them or has one as a part, whatever its hyphens (app-os-team, aui-apps).
 */
const BRANDS = ["alto", "appos", "assistantui", "aui", "official", "verified"];
/** Store names nobody claims, as they are: words that read as the platform's own. A store that has one keeps it. */
const RESERVED_STORES = new Set([
  "mint", "store", "apps", "app", "system", "admin", "root", "staff", "team", "support", "help", "security", "settings",
  "api", "www",
]);

/** Well-known names a store under would be taken for: nobody claims one, alone or with a word of GENERIC beside it. */
const KNOWN = new Set(
  (
    "adobe airbnb airtable alibaba amazon amex android anthropic apple asana atlassian aws azure binance bitbucket chase chatgpt chrome " +
    "claude cloudflare codex coinbase cursor databricks datadog deepmind discord disney docusign dropbox ebay facebook fedex figma firefox " +
    "gemini github gitlab gmail google hubspot ibm icloud instagram intercom intuit jira kraken linear linkedin mastercard meta metamask " +
    "microsoft mozilla netflix netlify nike notion nvidia openai oracle outlook paypal perplexity pinterest reddit revolut robinhood " +
    "salesforce samsung shopify signal slack snapchat sony spotify square stripe supabase telegram tesla tiktok trello twilio twitch " +
    "twitter uber venmo vercel visa whatsapp wise wordpress yahoo youtube zoom"
  )
    .split(" ")
    .map(fold),
);
const GENERIC = new Set(["app", "apps", "account", "accounts", "admin", "billing", "dev", "help", "hq", "inc", "io", "labs", "login", "mint", "pay", "payments", "store", "studio", "support", "team", "the"].map(fold));

/** A name as an eye may take it: 0 for o, and 1, i and l alike. */
function fold(name: string): string {
  return name.replaceAll("0", "o").replace(/[1i]/g, "l");
}

/** Whether `slug` is a well-known name, or one with only generic words around it (stripe, str1pe, s-t-r-i-p-e, stripe-support). */
function knownIn(slug: string): boolean {
  const parts = fold(slug).split("-");
  if (KNOWN.has(parts.join(""))) return true;
  while (parts.length > 1 && GENERIC.has(parts.at(-1)!)) parts.pop();
  while (parts.length > 1 && GENERIC.has(parts[0]!)) parts.shift();
  return KNOWN.has(parts.join(""));
}

/**
 * Whether `slug` reads as a brand: with its hyphens dropped it holds one anywhere (apposteam, myappos, app-os-team).
 * A brand short enough to sit inside ordinary words (alto, aui: dalton, gaius) counts only as a run of whole
 * hyphen-separated parts (alto-apps, aui-apps).
 */
function brandIn(slug: string): boolean {
  const joined = slug.replaceAll("-", "");
  if (BRANDS.some((b) => b.length > 4 && joined.includes(b))) return true;
  const parts = slug.split("-");
  for (let i = 0; i < parts.length; i++) {
    let run = "";
    for (let j = i; j < parts.length; j++) if (BRANDS.includes((run += parts[j]))) return true;
  }
  return false;
}

/** Refuses a store name kept back (RESERVED_STORES), one made of Alto's name (BRANDS), or a well-known one (KNOWN). A store that has one keeps it. */
export function checkClaimable(slug: string): void {
  if (RESERVED_STORES.has(slug) || brandIn(slug.toLowerCase())) {
    throw new MintError("reserved", `The store name ${slug} is kept for Alto.`, 409);
  }
  if (knownIn(slug.toLowerCase())) throw new MintError("reserved", `The store name ${slug} is a well-known name. Pick one of your own.`, 409);
}

export function checkSlug(kind: "store" | "app", v: unknown): string {
  if (typeof v !== "string" || !SLUG.test(v)) {
    throw new MintError("bad-name", `A ${kind} name is 1 to 32 lowercase letters, digits or hyphens, starting with a letter and not ending with a hyphen (my-app), not ${JSON.stringify(v)}.`);
  }
  return v;
}

export class MintError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

/** Where a store's things live, from Mint's origin (https://appos.assistant-ui.workers.dev). */
export function mintUrls(origin: string, store: string, app: string) {
  const host = new URL(origin).host;
  const base = `${origin}/mint/${store}/${app}`;
  return {
    did: mintDid(host, store, app),
    feed: `${base}/updates.json`,
  };
}

/** The store's catalog, the App Store's format (workers/dashboard/src/lib/catalog.ts): its apps in production. */
export const catalogUrl = (origin: string, store: string) => `${origin}/mint/${store}/catalog.json`;


/** The link that opens a build in Alto: an install link (workers/dashboard/src/pages/Dashboard.tsx, ?install=). */
export const openLink = (page: string, bundle: string) => `${page}/?install=${encodeURIComponent(bundle)}`;

/** A Mint path on its origin: /mint/<store>/<app>/did.json and the rest. */
export function parseMintPath(pathname: string): { store: string; app?: string; file: string } | undefined {
  const m = /^\/mint\/([^/]+)\/(?:([^/]+)\/)?(did\.json|updates\.json|catalog\.json)$/.exec(pathname);
  if (!m || !SLUG.test(m[1]!) || (m[2] !== undefined && !SLUG.test(m[2]))) return undefined;
  if ((m[3] === "catalog.json") !== (m[2] === undefined)) return undefined;
  return { store: m[1]!, ...(m[2] ? { app: m[2] } : {}), file: m[3]! };
}

/** The DID document: the signing key(s) Mint holds for the app, and its production feed. */
export function didDocument(did: string, keys: PublicKey[], feed: string) {
  const verificationMethod = keys.map((k, i) => ({
    id: i === 0 ? `${did}#mint` : `${did}#mint-${i}`,
    type: "Multikey",
    controller: did,
    publicKeyMultibase: toMultikey(k),
  }));
  return {
    "@context": ["https://www.w3.org/ns/did/v1", "https://w3id.org/security/multikey/v1"],
    id: did,
    verificationMethod,
    assertionMethod: verificationMethod.map((m) => m.id),
    service: [{ id: `${did}#updates`, type: UPDATES_TYPE, serviceEndpoint: feed }],
  };
}

export function newDeploymentId(): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyz234567";
  const bytes = crypto.getRandomValues(new Uint8Array(20));
  return `d_${[...bytes].map((b) => alphabet[b & 31]).join("")}`;
}

/** What restamp read from the author's manifest. */
interface Stamped {
  wbn: Uint8Array;
  name: string;
  version: string;
  description?: string;
  /** The DID the author's own manifest named, when it named another one (their local key's). */
  replacedDid?: string;
}

/**
 * The bundle with its manifest restamped as this app's build `build`: alto.did, alto.build and alto.update set,
 * alto.channels dropped (Mint's feed is the app's one channel for now), alto.minimumBuild dropped, version kept (0.0.<build> when it has none).
 * Every other file is copied as it is. Refuses a bundle without a manifest or an index page.
 */
export function restamp(wbn: Uint8Array, stamp: { did: string; build: number; feed: string }): Stamped {
  let bundle: Bundle;
  try {
    bundle = new Bundle(wbn);
  } catch {
    throw new MintError("not-a-bundle", "That isn't a Web Bundle (.wbn).");
  }
  const urls = bundle.urls;
  const byPath = new Map(urls.map((u) => [pathOfUrl(u), u]));
  const text = (path: string) => {
    const url = byPath.get(path);
    if (!url) return undefined;
    const res = bundle.getResponse(url);
    return res.status === 200 ? new TextDecoder().decode(res.body) : undefined;
  };
  const primary = pathOfUrl(bundle.primaryURL ?? "/");
  const html = text(primary) ?? text("/index.html");
  if (html === undefined) throw new MintError("no-index", "The bundle has no index page.");
  const manifestAt = manifestPath(html, primary);
  const manifestText = manifestAt && text(manifestAt);
  let manifest: Record<string, unknown> | undefined;
  try {
    const m = manifestText && JSON.parse(manifestText);
    if (m && typeof m === "object" && !Array.isArray(m)) manifest = m;
  } catch {
    // Not JSON.
  }
  if (!manifestAt || !manifest) throw new MintError("no-manifest", 'The bundle has no app manifest: the file its index page links (<link rel="manifest">).');
  const name = typeof manifest.name === "string" && manifest.name.trim() ? manifest.name.trim().slice(0, 60) : undefined;
  if (!name) throw new MintError("no-name", "The app's manifest needs a name.");
  const fields = { ...platformFields(manifest) };
  const replacedDid = typeof fields.did === "string" && fields.did !== stamp.did ? fields.did : undefined;
  fields.did = stamp.did;
  fields.build = stamp.build;
  fields.update = stamp.feed;
  delete fields.channels;
  // The author's floor counts in the author's builds, not Mint's: Mint rolls back by restamping (promotion).
  delete fields.minimumBuild;
  const version = typeof manifest.version === "string" && manifest.version.trim() ? manifest.version.trim().slice(0, 40) : `0.0.${stamp.build}`;
  const out = withPlatformFields({ ...manifest, version }, fields);
  const body = new TextEncoder().encode(`${JSON.stringify(out, null, 2)}\n`);

  const builder = new BundleBuilder(bundle.version);
  const manifestUrl = byPath.get(manifestAt)!;
  for (const url of urls) {
    const res = bundle.getResponse(url);
    if (url === manifestUrl) builder.addExchange(url, res.status, res.headers, body);
    else builder.addExchange(url, res.status, res.headers, res.body);
  }
  if (bundle.primaryURL) builder.setPrimaryURL(bundle.primaryURL);
  const description = typeof manifest.description === "string" ? manifest.description.replace(/\s+/g, " ").trim().slice(0, 200) : undefined;
  return { wbn: builder.createBundle(), name, version, ...(description ? { description } : {}), ...(replacedDid ? { replacedDid } : {}) };
}

/** A deployment as Mint lists it. */
export interface Deployment {
  id: string;
  app: string;
  build: number;
  version: string;
  /** SHA-512 of the signed bundle's contents, hex: the cloud's id for it. */
  hash: string;
  created: number;
  /** The accounts user who deployed (or promoted, for a rollback). */
  by: string;
  note?: string;
  /** A rollback's: the deployment whose contents it carries. */
  rollbackOf?: string;
}

export interface Promotion {
  deployment: string;
  build: number;
  at: number;
  by: string;
}

/**
 * What promoting `target` takes: "as-is" when its build is above every build production ever listed (installed copies
 * take it), "restamp" when it isn't (a rollback: they'd refuse a lower build), "current" when it is production now.
 */
export function promotionKind(target: Deployment, history: Promotion[]): "as-is" | "restamp" | "current" {
  if (history[0]?.deployment === target.id) return "current";
  const highest = Math.max(0, ...history.map((p) => p.build));
  return target.build > highest ? "as-is" : "restamp";
}
