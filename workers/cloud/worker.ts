// appOS cloud: runs app backends that signed bundles carry, one supervised
// instance per LiveWorker, each with its own SQLite.
//
// The worker has no public route. Two callers reach it over service bindings:
//   AppEntry    the dashboard worker, for an app's requests: /api/cloud/app/* (the backend handle, with the app's
//               token), a CLI's /api/cloud/cli/app/* (as /v1/<rest>), and a file's address (as /v1/at/…). No app
//               origin has a path to it.
//   ShellEntry  the dashboard worker, for the rest of /api/cloud/* (token minting, bundle upload, notifications,
//               the drive, relays, Mint), with the person's assistant-ui access token when signed in.
//
// Durable Objects (wrangler.jsonc's migrations):
//   AppRunner       the supervisor of one instance; the app's class runs inside it as a facet (Worker Loader +
//                   ctx.facets) with its own SQLite
//   AppStore        one per app DID: verified bundles by hash, LiveWorker quotas
//   KeyStore        one: the platform key that signs app tokens
//   Inbox           one per user: notifications apps sent them, the apps they have files of, their profile
//   Drive           one per user: their folders, and the name and folder of each file they own (drive.ts)
//   Directory       one: handles, each person's unique name here (handles.ts)
//   Workspace       one per user: the agents connected to their workspace MCP server (<handle>/mcp), the files
//                   attached to each (workspace.ts), and their webhook relays' count
//   AiAccount       one per user: their AI key (encrypted) and each app's spend limit (ai-account.ts)
//   GithubAccount   one per user: their connections (ConnectionsAccount, connections-account.ts)
//   LiveFile        one per live file: no owner, the link is the key; text + live sync (livefile.ts)
//   FileQuota       one per client IP: how many live files it made lately (livefile.ts)
//   HookRelay       one per webhook relay: deliveries waiting for a personal host (relay.ts)
//   SignInRenewals  one: sign-in renewals in flight (renewals.ts)
//   OAuthClients    one: registered OAuth clients and their rate limits (oauth-clients.ts)
//   MintStore       one per Mint store (mint.ts)
import { randomId } from "./b64";
import { DurableObject, WorkerEntrypoint, type DurableObjectState } from "cloudflare:workers";
import { MEMBERS_ONLY, NotAMember, SignInUnavailable, accountsAuth, sharedVerify, membershipOf, type Membership } from "./auth";
import { fetchDidDocument, readCapped } from "../dashboard/src/lib/swbn/did-fetch";
import { labelForId, labelForUrl, parseDid } from "../dashboard/src/lib/swbn/identity";
import { isStorePath } from "../dashboard/store";
import type { Upload } from "../dashboard/store-uploads";
import { BUNDLE_MAX_BYTES, MANIFEST_MAX_BYTES, checkUpdateUrl, parseUpdateManifest, type UpdateEntry } from "../dashboard/src/lib/swbn/updates";
import {
  BUNDLE_PART_BYTES,
  DeployError,
  MAX_PARTS_BUNDLE_BYTES,
  releaseLess,
  releaseOf,
  signedByDid,
  verifyDeploy,
  verifyDeployRange,
  verifyPartsHead,
  type Deployed,
  storedDeployed,
  type DeployResult,
} from "./deploy";
import { normalizeAppUrl } from "../dashboard/src/lib/remote";
import { MAX_HEAD } from "../dashboard/src/lib/swbn/range";
import { sha256Hex } from "../dashboard/src/lib/swbn/digest";
import { BUNDLES_ORIGIN, BUNDLE_BY_HASH, bundleObject, bundleUrl } from "../dashboard/src/lib/bundle-url";
import { AI_REFUSED_HEADER, AI_SINCE_HEADER } from "../dashboard/src/lib/cloud-headers";
import { partsProofs, PROOF_MS, removalProof } from "../dashboard/src/lib/swbn/parts";
import { wholeHead } from "../dashboard/src/lib/swbn/range";
import { hex } from "../dashboard/src/lib/swbn/digest";
import { compareReleases, isDisplayVersion, parseBuild, releaseLabel } from "../dashboard/src/lib/swbn/release";
import {
  APP_PROTOCOL,
  API_PREFIX,
  BEARER_PROTOCOL,
  OriginError,
  bearerOf,
  checkShell,
  cliUrlApp,
  isPlatformHost,
  instanceName,
  parseTarget,
  type InstanceTarget,
} from "./routing";
import { checkEgress, type Network } from "./egress";
import { liveWorkerId, parseLiveWorkerId, purgeAt, trashExpired, type GrantRole, type Role } from "../dashboard/src/lib/live-workers/model";
import { AgentGrants, isRefusal, type AgentGrant, type Refusal as AgentRefusal } from "./agents";
import { OAuthClients } from "./oauth-clients";
import { oauthRoute } from "./oauth-routes";
import { accountsMembership } from "./accounts-membership";
import { parseResource, parseResourcePath, resourceMetadataUrl, underResource, type ClientKind } from "./oauth";
import { FileQuota, LiveFile, liveFileRoute } from "./livefile";
import { HookRelay, relayRoute } from "./relay";
import { RELAY_LIMITS } from "./relay-client";
import { SignInRenewals } from "./renewals";
import { loggedAlarm } from "./alarm-error";
import { COMPATIBILITY_DATE, configVersion } from "./runtime";
import { invocationLine, logText, routeOf, type TracedInvocation } from "./invocation-log";
import { toRunner } from "./runner-reset";
import { leaving, readJson, readRequestCapped } from "./bodies";
import { APPOS_GATEWAY_KEY, gatewayResponse, isApposGatewayCall, modelCall, type CallBudget, type Refusal } from "./ai";
import { MAX_AI_REQUEST } from "../dashboard/src/lib/ai-call";
import { AiAccount, parsePolicy } from "./ai-account";
import { MintStore, mintCall, mintDeploy, mintOrigin, mintPublic } from "./mint";
import { MAX_DEPLOY_BYTES, MintError, parseMintPath } from "./mint-core";
import { isAiKey } from "./ai-keys";
import { ConnectionsAccount, membersOnly, parseConnectionPolicy, type CustomInput } from "./connections-account";
import { CUSTOM_ID, type ConnectionPolicy, type ConnectionResult, type ConnectionsSummary, type CustomSummary, type RefusalCode } from "./connections";
import { providerOf } from "./providers";
import { parseConnections } from "../dashboard/src/lib/swbn/manifest";
import { NO_KEY_MESSAGE, overLimitMessage, type AppPolicy } from "../dashboard/src/lib/ai-spend";
import { MAX_UPLOAD_BYTES, SECRETS_TOO_BIG, SecretsError, verifySecrets } from "./secrets";
import { fromBase64 } from "../dashboard/src/lib/swbn/keys";
import { DriveError, ROOT, Tree, baseName, fileAt, type DriveFile, type Folder } from "./drive";
import { Directory as HandleDirectory } from "./handles";
import { HandleError, cleanHandle } from "../dashboard/src/lib/handles";
import { addressPath, parseGitAddress } from "../dashboard/src/lib/address";
import { MAX_REPORTS, MAX_REPORTS_BYTES, SHELL_APP, isReportApp, readErrorReports, urlAppReportId } from "../dashboard/src/lib/error-reports";
import { MAX_PERF, MAX_PERF_BYTES, readPerfReports, reportVersion } from "../dashboard/src/lib/perf-reports";
import { Unreachable, WorkspaceFiles, parseWorkspaceResource, workspaceCovers, workspacePath, type Attachment } from "./workspace";
// The MCP SDK comes in with the workspace's first request (#asWorkspace), not with every isolate's start.
import type { ReadBudget, WorkspaceFile } from "./workspace-mcp";
import { SIG_PARAM, canonicalPath, checkSig, importUrlKey, sealAnswer, signedAnswer } from "./signed-url";
import { withoutCookies } from "./cookies";
import { FILE_TOKEN_TYPE, TOKEN_LIFETIME_S, TOKEN_ISSUER, TokenError, WORKSPACE_TOKEN_TYPE, carriesPlatformToken, peekTokenType, verifyFileToken, verifyWorkspaceToken, generatePlatformKey, importSigningKey, importVerifyingKey, mintAppToken, verifyAppToken, type SigningKey, type VerifyingKey } from "./token";
import { NO_STORE, fail, json } from "./answers";

export interface Env {
  LOADER: WorkerLoader;
  /**
   * An R2 bucket: blob storage for LiveWorkers (env.appos.blobs), and the bundles sent in parts while they are checked (AppStore.putParts).
   */
  BLOBS: R2BucketLike;
  /**
   * An R2 bucket of every bundle an AppStore keeps, by hash, served publicly from its custom domain (BUNDLES_ORIGIN).
   * Only AppStore writes it, and only a bundle it verified.
   */
  BUNDLES: R2BucketLike;
  /** The accounts origin whose access tokens the shell presents. */
  AUI_ISSUER: string;
  /** The dashboards' resources (space-separated): each one's origin client id. */
  AUI_AUDIENCE: string;
  /** The cloud's own client at accounts, which asks it about people again (accounts-membership.ts). */
  ACCOUNTS_CLIENT_ID?: string;
  /** Secret: that client's Ed25519 key, which the worker-key job registers and writes. Unset: refreshes read kept sign-ins only. */
  AUI_CLIENT_KEY?: string;
  /** The shell origins (space-separated) whose page may use app backends. */
  APPOS_SHELL_ORIGINS: string;
  /**
   * Secret: 32 random bytes (base64) that seal users' AI keys and their connections' credentials
   * (workers/cloud/ai-keys.ts). Replacing it makes both unreadable.
   */
  APPOS_AI_KEYS_SECRET?: string;
  /** appOS's GitHub App (workers/cloud/github.ts): client id and secret, Worker secrets. Without them GitHub is off. */
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  /** appOS's GitHub App's slug, for Settings' install link: a Worker secret, so a deploy's vars block leaves it. */
  GITHUB_APP_SLUG?: string;
  /**
   * The hosted dashboard's origins, space separated (appos, and app-os, whose folders builds still name). Their
   * store-only app folders (workers/dashboard/store.ts) answer 401 to the public, so feeds and bundles there, and the builds
   * those feeds list by hash, are read through STORE_FILES, the dashboard's StoreFiles entrypoint.
   */
  APPOS_STORE_ORIGIN?: string;
  STORE_FILES: { fetch(request: Request): Promise<Response> };
  /** "delete": the scheduled cleanup deletes what it finds; anything else, unset included, is a dry run that only counts. */
  OAUTH_RETENTION?: string;
  /** Mint: the Mint app's DID, the one app whose LiveWorkers may call env.appos.host.call("mint", …). */
  MINT_APP?: string;
}

/** The little of R2 the blob store and the bundles sent in parts use. */
export interface R2BucketLike {
  put(key: string, value: ArrayBuffer | Uint8Array | ReadableStream, options?: { httpMetadata?: Record<string, string> }): Promise<unknown>;
  get(key: string, options?: { range: { offset: number; length?: number } }): Promise<{ size: number; body: ReadableStream<Uint8Array>; arrayBuffer(): Promise<ArrayBuffer> } | null>;
  head(key: string): Promise<{ size: number } | null>;
  delete(keys: string | string[]): Promise<void>;
  createMultipartUpload(key: string): Promise<R2UploadLike>;
  resumeMultipartUpload(key: string, uploadId: string): R2UploadLike;
}
interface R2UploadLike {
  uploadId: string;
  uploadPart(partNumber: number, value: Uint8Array): Promise<{ etag: string }>;
  complete(parts: { partNumber: number; etag: string }[]): Promise<{ size: number }>;
  abort(): Promise<void>;
}

/**
 * Where a bundle sent in parts is kept in the bucket. LiveWorkers' blobs sit under 64-hex prefixes (r2Objects), so
 * nothing of theirs is under "bundles/".
 */
const bundleKey = (did: string, hash: string) => `bundles/${did}/${hash}`;

/**
 * How a bundle is kept in BUNDLES (bundleObject), so its custom domain serves it as the cloud always has. The zone adds
 * what R2 can't keep: Content-Security-Policy and X-Content-Type-Options.
 */
const BUNDLE_HTTP = { contentType: "application/octet-stream", contentDisposition: "attachment", cacheControl: "public, max-age=31536000, immutable" };


export const shellOrigins = (env: Env) => (env.APPOS_SHELL_ORIGINS ?? "").split(/\s+/).filter(Boolean);
const storeOrigins = (env: Env) => (env.APPOS_STORE_ORIGIN ?? "").split(/\s+/).filter(Boolean);

// --- Limits
/** A full store (LIMITS.bundlesPerApp) prunes down to this many bundles, so it doesn't prune on every new build. */
const BUNDLES_AFTER_PRUNE = 40;
/** The newest builds a store never prunes: pages a few builds behind still find theirs. */
const BUNDLES_KEPT_NEWEST = 10;
/** The App Store uploads an app's feed lists (AppStore.fetch's /put?publish). */
const STORE_FEED_KEPT = 5;
// One AppStore instance reserved for the Store's derived index. App instances are named by DID.
const STORE_CATALOG = "store-catalog";
const CATALOG_MAX_AGE = 10 * 60 * 1000;
export const LIMITS = {
  /** Request bodies from app frames. */
  requestBytes: 1024 * 1024,
  /** LiveWorkers one user may own per app. */
  liveWorkersPerUser: 50,
  /** Bundles the cloud keeps per app; a new one past it prunes builds no LiveWorker runs (AppStore.#makeRoom). */
  bundlesPerApp: 50,
  /** Apps ShellEntry GET /actors lists one user's LiveWorkers of (the most recent). */
  appsPerUser: 200,
  /** A facet's SQLite; above it, writes that grow it are refused (runtime.ts sealCtx). */
  storageBytes: 256 * 1024 * 1024,
  /** Per invocation of app code. */
  cpuMs: 5000,
  /** Per request of an app's server. A LiveWorker's facet has FACET_BUDGET (workers/cloud/facet-budget.ts). */
  subRequests: 50,
  /** Notifications per instance per hour. */
  notifyPerHour: 30,
  membersPerLiveWorker: 100,
  /** Access events waiting for an app that doesn't take them (oldest dropped). */
  accessQueue: 200,
  /** Webhook deliveries per LiveWorker per minute. */
  webhooksPerMinute: 120,
  /** Requests from the open web to one LiveWorker its owner opened. */
  openWebPerMinute: 600,
  /**
   * The most room for blobs the cloud gives one LiveWorker when its owner allows it; every one has BLOB_LIMITS.totalBytes (1 GB) without asking.
   */
  blobRoomBytes: 20 * 1024 ** 3,
  /** Members whose profile a LiveWorker has never seen are looked up at most this often. */
  profileLookupMs: 10 * 60_000,
  // AI has no call caps here: every call runs on the user's own key, under
  // each app's daily spend limit (workers/cloud/ai-account.ts), at most
  // MAX_OUTPUT_TOKENS a call, DEFAULT_OUTPUT_TOKENS unless it asks (workers/cloud/ai.ts).
} as const;



/** What every request without the platform's sign-in gets, unless it reaches a file its owner opened to the web. */
export const signedOut = () => fail("signed-out", "Sign in to appOS to use this app's cloud.", 401);

/**
 * A file's address, refused (AppEntry #atAddress): the one answer for an address that names nothing and for every
 * refusal of one that does, so nobody learns a file is there. Its challenge names the resource's metadata (RFC 9728),
 * from the path alone: appOS's OAuth server for an agent. At git's routes the resource is the
 * repository (…/<name>.git), and a Basic challenge follows, so git asks for a password: an appOS token, or one from
 * the file's app for a file its owner opened to the web. `invalid` says a token came and wasn't good here.
 */
function nothingAtAddress(origin: string, pathname: string, invalid = false): Response {
  const git = parseGitAddress(pathname);
  const resource = git ? pathname.slice(0, -git.route.length) : pathname;
  const headers = new Headers({ "Content-Type": git ? "text/plain; charset=utf-8" : "application/json", ...NO_STORE });
  headers.append("WWW-Authenticate", `Bearer resource_metadata="${resourceMetadataUrl(`${origin}${resource}`)}"${invalid ? ', error="invalid_token"' : ""}`);
  if (git) headers.append("WWW-Authenticate", 'Basic realm="appOS", charset="UTF-8"');
  const body = git
    ? "Nothing here, or not for you. Git asks for a password: give it an appOS token for this repository, or an access token from the file's app.\n"
    : JSON.stringify({ error: invalid ? "invalid_token" : "signed-out", message: "Nothing here, or not for you. Sign in through appOS (the resource metadata in WWW-Authenticate) for a token for this address." });
  return new Response(body, { status: 401, headers });
}

/** Set by the runner on its own refusal of an agent's token (the edge answers it as nothing at the address). */
export const AGENT_REFUSED = "x-appos-agent-refused";
/** Requests at an address whose body AppEntry streamed on to a runner, which reads it (workers/cloud/bodies.ts). */
const streamedOn = new WeakSet<Request>();

export function log(event: string, fields: Record<string, unknown>) {
  console.log(JSON.stringify({ src: "appos-cloud", event, ...fields }));
}


/**
 * The DID resolver the shared verification code uses (/__appos/did?id=…). Mint's own DID documents (workers/cloud/mint.ts)
 * are read from its store here, not over the internet: the same document the public route serves.
 */
export function didFetcher(env: Env, exports: any) {
  const origin = mintOrigin(env);
  const fetcher = async (url: string, init?: RequestInit) => {
    const u = new URL(url);
    const m = u.origin === origin ? parseMintPath(u.pathname) : undefined;
    if (!m || m.file !== "did.json") return fetch(url, init);
    const doc = await mintPublic(exports, m.store, m.app, m.file);
    return doc ? new Response(JSON.stringify(doc), { headers: { "content-type": "application/did+json" } }) : new Response("Not found", { status: 404 });
  };
  return (u: string) => fetchDidDocument(new URL(u, "https://cloud.invalid"), fetcher);
}



/**
 * A JSON body, capped at LIMITS.requestBytes as it arrives (a chunked request declares no Content-Length for AppEntry to
 * refuse): null when it is not JSON, undefined over the cap.
 */
export const jsonBody = (request: Request): Promise<unknown> => readJson(request, LIMITS.requestBytes);

/** A public file over the cap it was read with. */
export class TooBig extends Error {}

/** GETs a public https URL: no redirects, capped, timed out (TooBig past `max`). */
export async function getPublic(env: Env, raw: string, max: number, timeoutMs: number): Promise<Uint8Array> {
  return (await getPublicWith(env, raw, max, timeoutMs)).bytes;
}

/**
 * getPublic, with the answer's Cache-Control (an OAuth client's metadata document is kept as long as it says).
 * `internal`: the dashboard's store-only folders are read through its entrypoint; without it (a client's document),
 * every URL is fetched as anyone on the internet would.
 */
async function getPublicWith(env: Env, raw: string, max: number, timeoutMs: number, internal = true): Promise<{ bytes: Uint8Array; cacheControl: string | null }> {
  const url = checkUpdateUrl(raw);
  if (typeof url === "string") throw new Error(url);
  const init: RequestInit = { redirect: "manual", signal: AbortSignal.timeout(timeoutMs) };
  // A build the cloud keeps, at its address or the old one: from the bucket.
  const kept = internal ? keptBundle(env, url) : undefined;
  if (kept) return readKept(env, kept, url, max);
  // The dashboard's store-only folders: through its internal entrypoint, never a public request.
  const store = internal && storeOrigins(env).includes(url.origin) && isStorePath(url.pathname);
  const res = store ? await env.STORE_FILES.fetch(new Request(url.href, init)) : await fetch(url.href, init);
  if (res.status >= 300 && res.status < 400) {
    // A store app's bundle (/apps/<app>/<app>.swbn) is its newest build's address.
    const to = store ? keptBundle(env, new URL(res.headers.get("location") ?? "", url)) : undefined;
    await res.body?.cancel();
    if (to) return readKept(env, to, url, max);
    throw new Error(`${url.href} redirects; redirects are not followed`);
  }
  if (!res.ok) throw new Error(`${url.host} answered ${res.status}`);
  const bytes = await readCapped(res, max);
  if (!bytes) throw new TooBig(`${url.href} is too big`);
  return { bytes, cacheControl: res.headers.get("cache-control") };
}

/**
 * The BUNDLES object a URL names: a build's address (bundleUrl), or its old one on a store origin
 * (/api/cloud/bundles/<DID>/<hash>, which redirects there).
 */
function keptBundle(env: Env, url: URL): string | undefined {
  const m =
    url.origin === BUNDLES_ORIGIN
      ? /^\/([^/]+)\/([0-9a-f]{128})$/.exec(url.pathname)
      : storeOrigins(env).includes(url.origin)
        ? BUNDLE_BY_HASH.exec(url.pathname)
        : null;
  if (!m) return undefined;
  try {
    return bundleObject(decodeURIComponent(m[1]!), m[2]!);
  } catch {
    return undefined;
  }
}

async function readKept(env: Env, key: string, url: URL, max: number): Promise<{ bytes: Uint8Array; cacheControl: string | null }> {
  const o = await env.BUNDLES.get(key);
  if (!o) throw new Error(`${url.host} answered 404`);
  const bytes = await readCapped(new Response(o.body, { headers: { "content-length": String(o.size) } }), max);
  if (!bytes) throw new TooBig(`${url.href} is too big`);
  return { bytes, cacheControl: BUNDLE_HTTP.cacheControl };
}

// --- Following the feeds

/** How often an app's store reads its feeds while it has LiveWorkers. */
const FEED_POLL_MS = 60_000;
/** Polls a LiveWorker whose check failed is asked again on, for one feed build. */
const FEED_RETRIES = 30;


export async function readFeed(env: Env, feed: string): Promise<UpdateEntry[]> {
  return parseUpdateManifest(JSON.parse(new TextDecoder().decode(await getPublic(env, feed, MANIFEST_MAX_BYTES, 10_000))), feed);
}

/** One feed entry: its build, version and bundle. */
export const listedKey = (e: UpdateEntry) => `${e.build ?? ""}:${e.version}:${e.hash ?? e.src}`;






// --- Platform key

// The platform's keys and the signed-URL key are kept once read, as keys, never as a shared promise: a promise one
// request starts and others await can't settle once that request ends (an aborted call ends it), and the runtime then
// fails every request on the isolate that awaits it ("This promise was created by a request that has since ended",
// AUI-706). A request that finds none kept reads them itself.
let keyCache: { signing: SigningKey; verifying: VerifyingKey } | undefined;

export class KeyStore extends DurableObject<Env> {
  async key(): Promise<{ kid: string; privateJwk: JsonWebKey; publicJwk: JsonWebKey }> {
    const kv = this.ctx.storage.kv;
    let k = kv.get<{ kid: string; privateJwk: JsonWebKey; publicJwk: JsonWebKey }>("key");
    if (!k) {
      k = await generatePlatformKey();
      kv.put("key", k);
      log("platform-key", { kid: k.kid });
    }
    return k;
  }

  /** The deployment's secret for signed URLs (workers/cloud/signed-url.ts): 32 random bytes, made on first use, never sent. */
  async urlSecret(): Promise<Uint8Array> {
    const kv = this.ctx.storage.kv;
    let secret = kv.get<Uint8Array>("url-secret");
    if (!secret) {
      secret = crypto.getRandomValues(new Uint8Array(32));
      kv.put("url-secret", secret);
      log("url-secret", {});
    }
    return secret;
  }
}

let urlKeyCache: CryptoKey | undefined;
/** The HMAC key signed URLs are made and checked with. */
export async function urlKey(exports: any): Promise<CryptoKey> {
  if (urlKeyCache) return urlKeyCache;
  return (urlKeyCache = await importUrlKey(new Uint8Array(await exports.KeyStore.getByName("platform").urlSecret())));
}

async function platformKeys(exports: any): Promise<{ signing: SigningKey; verifying: VerifyingKey }> {
  if (keyCache) return keyCache;
  const k = await exports.KeyStore.getByName("platform").key();
  return (keyCache = { signing: await importSigningKey(k.kid, k.privateJwk), verifying: await importVerifyingKey(k.kid, k.publicJwk) });
}

// --- AppStore: verified bundles of one app, by hash

const CHUNK = 1024 * 1024;
/** How long an upload in parts stays open with no part coming (AppStore.beginParts), and at most, from its start. */
const UPLOAD_IDLE_MS = 30 * 60_000;
const UPLOAD_MS = 4 * 60 * 60_000;
/** The uploads in parts one opener may have open at once, of an app. */
const UPLOADS_OPEN = 2;
/**
 * An open upload in parts: the app and bundle it is for, who opened it (a person, or "" for the publisher into the
 * App Store), R2's upload id, the size it declared, when it began and when its last part came.
 */
interface OpenUpload {
  did: string;
  hash: string;
  by: string;
  upload: string;
  size: number;
  begun: number;
  at: number;
}
/** When an open upload ends unfinished. */
const uploadEnds = (u: OpenUpload) => Math.min(u.at + UPLOAD_IDLE_MS, u.begun + UPLOAD_MS);

export class AppStore extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    const sql = ctx.storage.sql;
    sql.exec(`CREATE TABLE IF NOT EXISTS bundles (hash TEXT PRIMARY KEY, version TEXT, record TEXT, created INTEGER)`);
    sql.exec(`CREATE TABLE IF NOT EXISTS chunks (hash TEXT, kind TEXT, idx INTEGER, data BLOB, PRIMARY KEY (hash, kind, idx))`);
    // Each LiveWorker's owner. The table keeps its old name: it holds stored data.
    sql.exec(`CREATE TABLE IF NOT EXISTS rooms (class TEXT, name TEXT, owner TEXT, PRIMARY KEY (class, name))`);
    // Who else holds a role in each LiveWorker, for appos.liveWorkers.list().
    sql.exec(`CREATE TABLE IF NOT EXISTS grants (class TEXT, name TEXT, user TEXT, role TEXT, PRIMARY KEY (class, name, user))`);
    sql.exec(`CREATE INDEX IF NOT EXISTS grants_user ON grants (user)`);
    // Each user's home file of this app (appos-examples/gallery/docs/01-spec/01-app-files.md, "Home files").
    sql.exec(`CREATE TABLE IF NOT EXISTS homes (owner TEXT PRIMARY KEY, class TEXT, name TEXT)`);
    // Trash: when the owner deleted it (null: not deleted) and the title it had on Home.
    // size: its storage in bytes, as its runner last measured it (the Files app shows it).
    // open_web: 1 while its owner has it open to the web (its runner holds the grant; this is for listing it).
    // updated: when it last changed, to the minute, as its runner saw it (made, then written to; appos.files.list()).
    // storage: the room for blobs its owner gave it past the 1 GB every file has (its runner holds it; for App info).
    for (const col of ["deleted INTEGER", "title TEXT", "size INTEGER", "open_web INTEGER", "updated INTEGER", "storage INTEGER"]) {
      try {
        sql.exec(`ALTER TABLE rooms ADD COLUMN ${col}`);
      } catch {
        // Added already.
      }
    }
  }

  /**
   * Moves an owner's LiveWorker to Trash (its runner said so). No longer their home file: the next open makes a new one.
   * Closed to the web too, as its runner closed it.
   */
  async trash(app: string, className: string, name: string, owner: string, title: string | null, now: number) {
    const sql = this.ctx.storage.sql;
    this.ctx.storage.kv.put("did", app);
    sql.exec(`UPDATE rooms SET deleted = ?, title = ?, open_web = NULL WHERE class = ? AND name = ? AND owner = ?`, now, title, className, name, owner);
    sql.exec(`DELETE FROM homes WHERE owner = ? AND class = ? AND name = ?`, owner, className, name);
    await this.#arm();
  }

  restore(className: string, name: string) {
    this.ctx.storage.sql.exec(`UPDATE rooms SET deleted = NULL, title = NULL WHERE class = ? AND name = ?`, className, name);
  }

  /** Forgets a LiveWorker that is gone for good. */
  forget(className: string, name: string) {
    const sql = this.ctx.storage.sql;
    for (const t of ["rooms", "grants", "homes"]) sql.exec(`DELETE FROM ${t} WHERE class = ? AND name = ?`, className, name);
  }

  /** An owner's Trash, newest first. */
  trashOf(owner: string): { id: string; name: string; role: Role; title?: string; deleted: number }[] {
    return this.ctx.storage.sql
      .exec(`SELECT class, name, title, deleted FROM rooms WHERE owner = ? AND deleted IS NOT NULL ORDER BY deleted DESC`, owner)
      .toArray()
      .map((r) => ({
        id: liveWorkerId({ host: "cloud", name: r.class as string, key: r.name as string }),
        name: r.class as string,
        role: "owner" as const,
        ...(r.title ? { title: r.title as string } : {}),
        deleted: r.deleted as number,
      }));
  }

  /** Deletes for good every LiveWorker in Trash for 30 days at `now`; how many. */
  async purge(now: number): Promise<number> {
    const did = this.ctx.storage.kv.get<string>("did");
    const rows = this.ctx.storage.sql.exec(`SELECT class, name, owner, deleted FROM rooms WHERE deleted IS NOT NULL`).toArray();
    let n = 0;
    for (const r of rows) {
      if (!did || !trashExpired(r.deleted as number, now)) continue;
      const target: InstanceTarget = { kind: "actor", className: r.class as string, name: r.name as string, path: "/" };
      await this.ctx.exports.AppRunner.getByName(instanceName(did, target)).platformPurge();
      this.forget(target.className, target.name);
      await this.ctx.exports.Drive.getByName(r.owner as string).forget(did, liveWorkerId({ host: "cloud", name: target.className, key: target.name }));
      n++;
    }
    if (n) log("trash-purged", { app: did, n });
    await this.#arm();
    return n;
  }

  /** One alarm for two jobs: the next Trash purge and the next feed poll. */
  async #arm() {
    const first = this.ctx.storage.sql.exec(`SELECT min(deleted) AS at FROM rooms WHERE deleted IS NOT NULL`).one().at as number | null;
    const feed = this.ctx.storage.kv.get<number>("feed-next");
    const uploads = this.#uploads().map(uploadEnds);
    const at = [first === null ? undefined : purgeAt(first), feed, ...uploads].filter((t): t is number => t !== undefined);
    if (at.length === 0) await this.ctx.storage.deleteAlarm();
    else await this.ctx.storage.setAlarm(Math.min(...at));
  }

  async alarm() {
    await loggedAlarm("AppStore", async () => {
      const now = Date.now();
      const feed = this.ctx.storage.kv.get<number>("feed-next");
      if (feed !== undefined && feed <= now) await this.#pollFeeds(now);
      await this.#endUploads((u) => uploadEnds(u) <= now);
      await this.purge(now);
    });
  }

  // --- Following the feeds: a new build reaches every LiveWorker of this app without anyone opening it

  /**
   * A LiveWorker of this app runs a build that trusts `feeds` (its requests say
   * so, at most once a minute): they join the feeds polled here, and the
   * poll starts if it isn't running. Only feeds a running build trusts are
   * read, never one a bundle merely names.
   */
  async watchFeeds(did: string, feeds: string[]) {
    const kv = this.ctx.storage.kv;
    if (!kv.get("did")) kv.put("did", did);
    const known = kv.get<string[]>("feeds") ?? [];
    const next = [...new Set([...feeds, ...known])].slice(0, 8);
    if (next.length !== known.length || next.some((f, i) => f !== known[i])) kv.put("feeds", next);
    if (next.length === 0 || kv.get<number>("feed-next") !== undefined) return;
    kv.put("feed-next", Date.now() + FEED_POLL_MS);
    await this.#arm();
  }

  /**
   * Every FEED_POLL_MS: reads the feeds this app's running builds trust
   * (watchFeeds). When their newest build is one it hasn't seen, it asks each
   * LiveWorker to check (platformFeedCheck): the LiveWorker reads its own running
   * build's feeds and upgrades by the same rules as a page's newer build, so
   * nothing here decides what runs. A feed that can't be read changes
   * nothing and is read again at the next poll; a LiveWorker whose check failed
   * is asked again at the next polls. Never throws.
   */
  async #pollFeeds(now: number) {
    const kv = this.ctx.storage.kv;
    const did = kv.get<string>("did");
    const feeds = kv.get<string[]>("feeds") ?? [];
    const live = this.ctx.storage.sql
      .exec(`SELECT class, name FROM rooms WHERE deleted IS NULL`)
      .toArray()
      .map((r) => ({ className: r.class as string, name: r.name as string }));
    // Nothing to follow: no LiveWorker, or no feed. A LiveWorker's next request starts it again.
    if (!did || feeds.length === 0 || live.length === 0) {
      kv.delete("feed-next");
      return;
    }
    kv.put("feed-next", now + FEED_POLL_MS);
    let newest: UpdateEntry | undefined;
    try {
      for (const feed of feeds) {
        for (const e of await readFeed(this.env, feed)) if (!newest || releaseLess(newest, e)) newest = e;
      }
    } catch (e) {
      log("feed-error", { app: did, message: e instanceof Error ? e.message : String(e) });
      return;
    }
    if (!newest) return;
    type Ask = { className: string; name: string; tries: number };
    const seen = listedKey(newest);
    const asks: Ask[] = kv.get<string>("feed-seen") === seen ? (kv.get<Ask[]>("feed-retry") ?? []) : live.map((a) => ({ ...a, tries: 0 }));
    if (asks.length === 0) return;
    const again: Ask[] = [];
    for (let i = 0; i < asks.length; i += 8) {
      const batch = asks.slice(i, i + 8);
      const results = await Promise.allSettled(
        batch.map((a) =>
          this.ctx.exports.AppRunner.getByName(instanceName(did, { className: a.className, name: a.name })).platformFeedCheck(),
        ),
      );
      results.forEach((r, j) => {
        if (r.status === "fulfilled") return;
        log("feed-check-error", { app: did, class: batch[j]!.className, message: r.reason instanceof Error ? r.reason.message : String(r.reason) });
        if (batch[j]!.tries + 1 < FEED_RETRIES) again.push({ ...batch[j]!, tries: batch[j]!.tries + 1 });
      });
    }
    kv.put("feed-seen", seen);
    kv.put("feed-retry", again);
  }

  /** The user's home file of this app, if it has one. */
  homeOf(owner: string): { className: string; name: string } | null {
    const r = this.ctx.storage.sql.exec(`SELECT class, name FROM homes WHERE owner = ?`, owner).toArray()[0];
    return r ? { className: r.class as string, name: r.name as string } : null;
  }

  /** Marks a LiveWorker the user's home file, unless one is already; returns the one that is. */
  setHome(owner: string, className: string, name: string): { className: string; name: string } {
    this.ctx.storage.sql.exec(`INSERT OR IGNORE INTO homes (owner, class, name) VALUES (?, ?, ?)`, owner, className, name);
    return this.homeOf(owner)!;
  }

  /** Records (or with role null, drops) a user's role in a LiveWorker. */
  setGrant(className: string, name: string, user: string, role: GrantRole | null) {
    const sql = this.ctx.storage.sql;
    if (role === null) sql.exec(`DELETE FROM grants WHERE class = ? AND name = ? AND user = ?`, className, name, user);
    else sql.exec(`INSERT OR REPLACE INTO grants (class, name, user, role) VALUES (?, ?, ?, ?)`, className, name, user, role);
  }

  /** Whether a LiveWorker is open to the web, as its runner says (App info and the Files app show it). */
  setOpenWeb(className: string, name: string, open: boolean) {
    this.ctx.storage.sql.exec(`UPDATE rooms SET open_web = ? WHERE class = ? AND name = ?`, open ? 1 : null, className, name);
  }

  /** The room for blobs a LiveWorker's owner gave it, as its runner says (null: the 1 GB every one has). App info lists it. */
  setStorage(className: string, name: string, bytes: number | null) {
    this.ctx.storage.sql.exec(`UPDATE rooms SET storage = ? WHERE class = ? AND name = ?`, bytes, className, name);
  }

  /** A LiveWorker's storage in bytes, as its runner measured it. */
  setSize(className: string, name: string, size: number) {
    this.ctx.storage.sql.exec(`UPDATE rooms SET size = ? WHERE class = ? AND name = ?`, size, className, name);
  }

  /** When a LiveWorker last changed, as its runner saw it (appos.files.list() shows it). */
  setUpdated(className: string, name: string, at: number) {
    this.ctx.storage.sql.exec(`UPDATE rooms SET updated = ? WHERE class = ? AND name = ?`, at, className, name);
  }

  /** Whether `user` holds a role on a file of `owner`'s here: a prior link, so a share to them needs no invite (#membersCall). */
  hasRoleFrom(owner: string, user: string): boolean {
    return this.ctx.storage.sql.exec(`SELECT 1 FROM grants g JOIN rooms r ON r.class = g.class AND r.name = g.name WHERE g.user = ? AND r.owner = ? AND r.deleted IS NULL LIMIT 1`, user, owner).toArray().length > 0;
  }

  /**
   * The LiveWorkers a user owns or holds a role in, newest owned first, with their size once measured and when they
   * last changed (`updated`, once known). `shared`: an owned one has someone else in it. `owner`: whose a granted one
   * is (their Drive names it).
   */
  liveWorkersOf(user: string): { id: string; name: string; role: Role; home?: true; size?: number; openWeb?: true; storage?: number; shared?: true; owner?: string; updated?: number }[] {
    const sql = this.ctx.storage.sql;
    const out: ReturnType<AppStore["liveWorkersOf"]> = [];
    const home = this.homeOf(user);
    const size = (r: Record<string, unknown>) => ({
      ...(typeof r.size === "number" ? { size: r.size } : {}),
      ...(r.open_web === 1 ? { openWeb: true as const } : {}),
      ...(typeof r.storage === "number" ? { storage: r.storage } : {}),
      ...(typeof r.updated === "number" ? { updated: r.updated } : {}),
    });
    const owned = sql.exec(
      `SELECT r.class, r.name, r.size, r.open_web, r.storage, r.updated, EXISTS (SELECT 1 FROM grants g WHERE g.class = r.class AND g.name = r.name) AS shared FROM rooms r WHERE r.owner = ? AND r.deleted IS NULL ORDER BY r.rowid DESC`,
      user,
    );
    for (const r of owned.toArray()) {
      const isHome = !!home && home.className === r.class && home.name === r.name;
      out.push({
        id: liveWorkerId({ host: "cloud", name: r.class as string, key: r.name as string }),
        name: r.class as string,
        role: "owner",
        ...(isHome && { home: true as const }),
        ...size(r),
        ...(r.shared ? { shared: true as const } : {}),
      });
    }
    const granted = sql.exec(
      `SELECT g.class, g.name, g.role, r.owner, r.size, r.open_web, r.storage, r.updated FROM grants g JOIN rooms r ON r.class = g.class AND r.name = g.name WHERE g.user = ? AND r.deleted IS NULL ORDER BY g.rowid DESC`,
      user,
    );
    for (const r of granted.toArray()) {
      out.push({ id: liveWorkerId({ host: "cloud", name: r.class as string, key: r.name as string }), name: r.class as string, role: r.role as Role, ...size(r), shared: true, owner: r.owner as string });
    }
    return out;
  }

  /** The role a user holds in a LiveWorker not in Trash, or null. */
  roleOf(className: string, name: string, user: string): Role | null {
    const sql = this.ctx.storage.sql;
    const room = sql.exec(`SELECT owner FROM rooms WHERE class = ? AND name = ? AND deleted IS NULL`, className, name).toArray()[0];
    if (!room) return null;
    if (room.owner === user) return "owner";
    const g = sql.exec(`SELECT role FROM grants WHERE class = ? AND name = ? AND user = ?`, className, name, user).toArray()[0];
    return g ? (g.role as Role) : null;
  }

  #write(hash: string, kind: string, bytes: Uint8Array) {
    for (let i = 0; i * CHUNK < bytes.length || i === 0; i++) {
      this.ctx.storage.sql.exec(
        `INSERT OR REPLACE INTO chunks (hash, kind, idx, data) VALUES (?, ?, ?, ?)`,
        hash,
        kind,
        i,
        bytes.subarray(i * CHUNK, (i + 1) * CHUNK),
      );
    }
  }

  #read(hash: string, kind: string): Uint8Array | undefined {
    const rows = this.ctx.storage.sql
      .exec(`SELECT data FROM chunks WHERE hash = ? AND kind = ? ORDER BY idx`, hash, kind)
      .toArray();
    if (rows.length === 0) return undefined;
    const parts = rows.map((r) => new Uint8Array(r.data as ArrayBuffer));
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) {
      out.set(p, at);
      at += p.length;
    }
    return out;
  }

  /** The record of a stored bundle (no code), or null. */
  get(hash: string): Deployed | null {
    const row = this.ctx.storage.sql.exec(`SELECT record FROM bundles WHERE hash = ?`, hash).toArray()[0];
    return row ? storedDeployed(JSON.parse(row.record as string) as Deployed) : null;
  }

  /** The stored bundle with the highest release, or null. */
  latest(): Deployed | null {
    let best: Deployed | null = null;
    for (const row of this.ctx.storage.sql.exec(`SELECT record FROM bundles`).toArray()) {
      const r = JSON.parse(row.record as string) as Deployed;
      if (!best || releaseLess(releaseOf(best), releaseOf(r))) best = r;
    }
    return best && storedDeployed(best);
  }

  /** A stored bundle's backend code and record. */
  code(hash: string): { record: Deployed; code: string } | null {
    const record = this.get(hash);
    const code = record && this.#read(hash, "code");
    return record && code ? { record, code: new TextDecoder().decode(code) } : null;
  }

  /**
   * A stored bundle's appos.server module and record, or `retired`: its build is below the highest appos.minimumBuild a
   * stored build declares. The client names the build it runs, and anyone may store an old signed build, so the
   * publisher's floor is what keeps an old server from running with today's secrets.
   */
  serverCode(hash: string): { record: Deployed; code: string } | { retired: number } | null {
    const record = this.get(hash);
    const code = record?.server && this.#read(hash, "server");
    if (!record || !code) return null;
    let floor = 0;
    for (const row of this.ctx.storage.sql.exec(`SELECT record FROM bundles`).toArray()) floor = Math.max(floor, (JSON.parse(row.record as string) as Deployed).minimumBuild ?? 0);
    if (floor && !((record.build ?? 0) >= floor)) return { retired: floor };
    return { record, code: new TextDecoder().decode(code) };
  }

  /** The app server's secrets (workers/cloud/secrets.ts) and their revision, which names the loaded code. */
  secrets(): { rev: number; values: Record<string, string> } {
    const s = this.ctx.storage.kv.get<{ rev: number; iat: number; values: Record<string, string> }>("secrets");
    return s ? { rev: s.rev, values: s.values } : { rev: 0, values: {} };
  }

  /** Replaces every secret with a verified upload; null for one not newer than the last. */
  setSecrets(values: Record<string, string>, iat: number): number | null {
    const kv = this.ctx.storage.kv;
    const prev = kv.get<{ rev: number; iat: number }>("secrets");
    if (prev && iat <= prev.iat) return null;
    const rev = (prev?.rev ?? 0) + 1;
    kv.put("secrets", { rev, iat, values });
    return rev;
  }

  /**
   * Verifies a signed bundle (sandbox rules, with the DID's keys as they are
   * now) and stores it by the SHA-512 of its inner .wbn. Storing changes no
   * instance: each instance decides on its own upgrades (AppRunner).
   */
  async put(bytes: Uint8Array, did: string, { frontendOnly = false, list = false }: { frontendOnly?: boolean; list?: boolean } = {}): Promise<Deployed> {
    return this.#keep(await verifyDeploy(bytes, undefined, { fetcher: didFetcher(this.env, this.ctx.exports), frontendOnly }), did, bytes, list);
  }

  /**
   * Stores a verified bundle: into BUNDLES, where it is served, before it is recorded, so a recorded bundle is always
   * there. Kept here: its record and its backend's code. `swbn` is its bytes, or, for one sent in parts, the size of
   * its object staged in BLOBS. With `list` (an App Store upload), one the feed would refuse is refused before anything
   * is kept.
   */
  async #keep(result: Omit<DeployResult, "swbn">, did: string, swbn: Uint8Array | number, list = false): Promise<Deployed> {
    if (result.record.did !== did) throw new DeployError(`This bundle is ${result.record.did}, not ${did}.`, "wrong-app");
    if (list) this.#listable({ build: result.record.build, hash: result.record.bundleHash });
    const existing = this.get(result.record.bundleHash);
    if (existing) return existing;
    if (this.#full()) await this.#makeRoom(did);
    // Another put of the same build may write it too: either copy is this build, signed for this DID.
    if (!this.get(result.record.bundleHash) && !this.#full()) await this.#publish(did, result.record.bundleHash, swbn);
    // The same bundle sent several times at once (LiveWorkers reading one feed): another put may have stored it, or
    // made the room, while this one awaited the verify or the prune. Nothing awaits from here on, so these checks and
    // the insert can't race.
    const stored = this.get(result.record.bundleHash);
    if (stored) return stored;
    if (this.#full()) throw new DeployError(`The cloud keeps at most ${LIMITS.bundlesPerApp} versions of an app.`, "quota", 507);
    const { record } = result;
    this.#write(record.bundleHash, "code", new TextEncoder().encode(result.code));
    if (result.serverCode !== undefined) this.#write(record.bundleHash, "server", new TextEncoder().encode(result.serverCode));
    this.ctx.storage.sql.exec(
      // The table's version and created columns stay for old rows; the record holds both (version, deployedAt).
      `INSERT INTO bundles (hash, record) VALUES (?, ?)`,
      record.bundleHash,
      JSON.stringify(record),
    );
    log("bundle-stored", { app: did, hash: record.bundleHash.slice(0, 16), version: record.version });
    return record;
  }

  /** Puts a verified bundle in BUNDLES: its bytes, or, for one sent in parts, its object in BLOBS as a stream. */
  async #publish(did: string, hash: string, swbn: Uint8Array | number) {
    const bundles = this.env.BUNDLES;
    if (typeof swbn !== "number") {
      await bundles.put(bundleObject(did, hash), swbn, { httpMetadata: BUNDLE_HTTP });
      return;
    }
    const staged = await this.env.BLOBS.get(bundleKey(did, hash));
    if (!staged) throw new DeployError("This cloud lost the bundle's parts: send it again.", "bad-parts");
    await bundles.put(bundleObject(did, hash), staged.body.pipeThrough(new (globalThis as any).FixedLengthStream(staged.size)), { httpMetadata: BUNDLE_HTTP });
  }

  /**
   * A bundle over 32 MB comes in parts, an R2 multipart upload, and is never held whole. This starts one, from the bundle's first bytes: its integrity block, which must be signed by a key the
   * DID lists now. So only the publisher's signature starts an upload, as it is the only credential of a whole one.
   * No `upload` in the answer: the store holds this bundle already.
   *
   * A signed head is public once its build is, so it alone must not open room. Into the App Store, where no sign-in
   * stands behind the upload, the sender proves it holds a key the DID lists now: `proof`, a signature made for this
   * upload in the last PROOF_MS (partsProof), and the build must be above the live one, as the publish itself
   * demands. Anywhere else the upload is `by` a signed-in person. Each opener has room of its own: one upload per
   * bundle (a new one ends the last), UPLOADS_OPEN per app, MAX_PARTS_BUNDLE_BYTES in all, so nobody holds the
   * publisher's. An upload takes only the parts its declared size has, stays open UPLOAD_IDLE_MS past its last part
   * and UPLOAD_MS at most; one that ends unfinished is aborted, which drops its parts (#endUploads).
   */
  async beginParts(head: Uint8Array, size: number, did: string, by: string, proof?: { at: number; signature: Uint8Array }): Promise<{ hash: string; upload?: string; partBytes: number }> {
    const bucket = this.env.BLOBS;
    if (!Number.isSafeInteger(size) || size < head.length) throw new DeployError("Say the bundle's size: ?size=<bytes>.", "bad-request");
    if (size > MAX_PARTS_BUNDLE_BYTES) throw new DeployError(`The bundle is over ${MAX_PARTS_BUNDLE_BYTES >> 30} GB.`, "too-big", 413);
    const now = Date.now();
    if (!by && !(proof && Math.abs(now - proof.at) <= PROOF_MS)) throw new DeployError("Sign the upload with the app's key, now (pnpm app publish does).", "no-proof", 403);
    const checked = await verifyPartsHead(
      { read: async (start, end) => head.subarray(start, end) },
      didFetcher(this.env, this.ctx.exports),
      by ? undefined : { texts: (hash) => partsProofs(did, size, hash, proof!.at), signature: proof!.signature },
    );
    if (checked.did !== did) throw new DeployError(`This bundle is ${checked.did}, not ${did}.`, "wrong-app");
    if (this.get(checked.hash)) return { hash: checked.hash, partBytes: BUNDLE_PART_BYTES };
    if (!by) this.#listable(checked);
    const mine = (u: OpenUpload) => u.by === by;
    await this.#endUploads((u) => (mine(u) && u.hash === checked.hash) || uploadEnds(u) <= now);
    // Nothing awaits between this check and the upload's write below but the create, after which it is checked again.
    const room = () => {
      const open = this.#uploads().filter(mine);
      return open.length < UPLOADS_OPEN && open.reduce((n, u) => n + u.size, size) <= MAX_PARTS_BUNDLE_BYTES && !open.some((u) => u.hash === checked.hash);
    };
    const busy = () => new DeployError("Other uploads of this app are open. Try again in a few minutes.", "busy", 409);
    if (!room()) throw busy();
    const upload = await bucket.createMultipartUpload(bundleKey(did, checked.hash));
    if (!room()) {
      await upload.abort().catch(() => {});
      throw busy();
    }
    this.ctx.storage.kv.put("uploads", [...this.#uploads(), { did, hash: checked.hash, by, upload: upload.uploadId, size, begun: now, at: now }]);
    await this.#arm();
    return { hash: checked.hash, upload: upload.uploadId, partBytes: BUNDLE_PART_BYTES };
  }

  /** The uploads in parts that are open (beginParts). */
  #uploads(): OpenUpload[] {
    return this.ctx.storage.kv.get<OpenUpload[]>("uploads") ?? [];
  }

  /** Ends the open uploads `which` picks: forgotten first, so no part or finish is taken for them, then aborted in R2, which drops their parts. */
  async #endUploads(which: (u: OpenUpload) => boolean) {
    const open = this.#uploads();
    const gone = open.filter(which);
    if (!gone.length) return;
    this.ctx.storage.kv.put("uploads", open.filter((u) => !gone.includes(u)));
    for (const u of gone) await this.env.BLOBS.resumeMultipartUpload(bundleKey(u.did, u.hash), u.upload).abort().catch(() => {});
  }

  /**
   * Whether part `n` belongs to an open upload: the one begun for this bundle, in time, and within its declared size.
   * A part that does keeps the upload open: it ends UPLOAD_IDLE_MS after its last.
   */
  partOpen(hash: string, upload: string, n: number): boolean {
    const open = this.#uploads();
    const u = open.find((x) => x.hash === hash && x.upload === upload);
    const now = Date.now();
    if (!u || uploadEnds(u) <= now || n < 1 || n > Math.ceil(u.size / BUNDLE_PART_BYTES)) return false;
    u.at = now;
    this.ctx.storage.kv.put("uploads", open);
    return true;
  }

  /** The bundles being checked now (putParts), by hash: one at a time, so a check never reads another upload's object. */
  #checking = new Set<string>();

  /**
   * Ends an upload in parts: R2 puts the parts together, and the object is checked where it lies, by ranges
   * (verifyDeployRange): the head's signatures and the DID's keys, then every byte after the head hashed once as a
   * stream (crypto.DigestStream) against the SHA-512 the signatures cover. Only then is it recorded, and only a
   * recorded bundle is served; one that fails is deleted. An object is written only here, under #checking and with no
   * record, so a stored bundle is never replaced.
   */
  async putParts(did: string, hash: string, uploadId: string | undefined, etags: string[], { frontendOnly = false, list = false, proven, by = "" }: { frontendOnly?: boolean; list?: boolean; proven?: () => Promise<boolean>; by?: string } = {}): Promise<Deployed> {
    const bucket = this.env.BLOBS;
    const key = bundleKey(did, hash);
    const existing = this.get(hash);
    if (existing) {
      if (uploadId) await bucket.resumeMultipartUpload(key, uploadId).abort().catch(() => {});
      // A stored build is listed only by its publisher: any signed build is stored by hash, and public once it is.
      if (list && !(await proven?.())) throw new DeployError("Sign the upload with the app's key, now (pnpm app publish does).", "no-proof", 403);
      return existing;
    }
    // An upload ends where it began, by whoever began it: into the App Store only one the publisher's proof opened
    // (beginParts), never a signed-in person's upload of a build the cloud doesn't list.
    const opened = this.#uploads().find((u) => u.hash === hash && u.upload === uploadId);
    if (!uploadId || !opened || opened.by !== by || !this.partOpen(hash, uploadId, etags.length)) throw new DeployError("That upload isn't open: start it again.", "no-upload", 404);
    if (this.#checking.has(hash)) throw new DeployError("This bundle is being checked already. Try again in a moment.", "busy", 409);
    this.#checking.add(hash);
    // Finishing ends the upload either way: R2 completes it, or it is aborted with its parts.
    this.ctx.storage.kv.put("uploads", this.#uploads().filter((u) => u.upload !== uploadId));
    try {
      let size: number;
      try {
        ({ size } = await bucket.resumeMultipartUpload(key, uploadId).complete(etags.map((etag, i) => ({ partNumber: i + 1, etag }))));
      } catch (e) {
        await bucket.resumeMultipartUpload(key, uploadId).abort().catch(() => {});
        throw new DeployError(`These parts don't make a bundle: ${e instanceof Error ? e.message : String(e)}`, "bad-parts");
      }
      try {
        if (size > MAX_PARTS_BUNDLE_BYTES) throw new DeployError(`The bundle is over ${MAX_PARTS_BUNDLE_BYTES >> 30} GB.`, "too-big", 413);
        const read = async (start: number, end: number) => {
          if (start >= size) return new Uint8Array(0);
          const o = await bucket.get(key, { range: { offset: start, length: Math.min(end, size) - start } });
          return new Uint8Array(await o!.arrayBuffer());
        };
        const result = await verifyDeployRange(
          { read },
          async (from) => {
            const digest = new (crypto as any).DigestStream("SHA-512");
            await (await bucket.get(key, { range: { offset: from } }))!.body.pipeTo(digest);
            return new Uint8Array(await digest.digest);
          },
          { fetcher: didFetcher(this.env, this.ctx.exports), frontendOnly },
        );
        if (result.record.bundleHash !== hash) throw new DeployError("This is not the bundle the upload was started for.", "verify");
        return await this.#keep(result, did, size, list);
      } finally {
        // Copied to BUNDLES once verified, or not recorded (it failed a check, or the same bundle came whole meanwhile):
        // either way nothing reads the staged object again.
        await bucket.delete(key).catch(() => {});
      }
    } finally {
      this.#checking.delete(hash);
    }
  }

  #full(): boolean {
    return (this.ctx.storage.sql.exec(`SELECT count(*) AS n FROM bundles`).one().n as number) >= LIMITS.bundlesPerApp;
  }

  /** The App Store's uploaded builds of this app, newest first (workers/dashboard/store-uploads.ts). */
  published(): Upload[] {
    return this.ctx.storage.kv.get<Upload[]>("store-feed") ?? [];
  }

  // Only the catalog instance uses these. A cold index asks each listed store once. A publish/removal invalidates
  // just its own row, including a read that was still in flight. A missed invalidation expires on its own.
  #readingHeads = new Map<string, Promise<void>>();

  async catalogHeads(dids: string[]): Promise<Record<string, Upload>> {
    const kv = this.ctx.storage.kv;
    const out: Record<string, Upload> = {};
    await Promise.all(dids.map(async (did) => {
      const key = "head:" + did;
      const cached = kv.get<{ at: number; head?: Upload }>(key);
      if (cached && Date.now() - cached.at < CATALOG_MAX_AGE) {
        if (cached.head) out[did] = cached.head;
        return;
      }
      let read = this.#readingHeads.get(did);
      if (!read) {
        const feed: Promise<Upload[]> = this.ctx.exports.AppStore.getByName(did).published();
        read = feed.then((feed) => {
          if (this.#readingHeads.get(did) === read) kv.put(key, { at: Date.now(), head: feed[0] });
        }).finally(() => {
          if (this.#readingHeads.get(did) === read) this.#readingHeads.delete(did);
        });
        this.#readingHeads.set(did, read);
      }
      // If an app is unavailable its Open can use its ordinary feed.
      try { await read; } catch { return; }
      const head = kv.get<{ head?: Upload }>(key)?.head;
      if (head) out[did] = head;
    }));
    return out;
  }

  forgetHead(did: string) {
    this.#readingHeads.delete(did);
    this.ctx.storage.kv.delete("head:" + did);
  }

  #feedChanged(did: string) {
    this.ctx.waitUntil(this.ctx.exports.AppStore.getByName(STORE_CATALOG).forgetHead(did));
  }

  /**
   * Throws unless the feed takes this build: it has one, above the live build's, or it is the live build again (a retry).
   * After a removal, above the last build it listed: installed copies never go down a build.
   */
  #listable({ build, hash }: { build?: number; hash: string }): number {
    if (build === undefined) throw new DeployError("An App Store build needs appos.build in its manifest.", "no-build");
    const head = this.published()[0];
    const live = Math.max(head?.build ?? 0, this.ctx.storage.kv.get<number>("store-floor") ?? 0);
    if (head?.hash !== hash && build <= live) throw new DeployError(`Build ${build} isn't newer than build ${live}, the live one.`, "not-newer", 409);
    return build;
  }

  /** Puts a stored build at the head of the App Store's feed. */
  #list(record: Deployed, did: string): Upload {
    const feed = this.published();
    const upload = { version: record.version, build: this.#listable({ build: record.build, hash: record.bundleHash }), hash: record.bundleHash };
    if (feed[0]?.hash === upload.hash) return feed[0];
    this.ctx.storage.kv.put("store-feed", [upload, ...feed].slice(0, STORE_FEED_KEPT));
    this.#feedChanged(did);
    log("store-published", { app: did, build: upload.build, hash: upload.hash.slice(0, 16) });
    return upload;
  }

  /**
   * Takes the app out of the App Store (DELETE /store/<DID>): its feed, and every build it holds with its bytes. Its
   * publisher asks: a key the DID's document lists now signed removalProof(did, at) as `signature`, within PROOF_MS
   * (signedByDid, as for an upload). So an app is removed before its DID document goes. Refused while the app has files:
   * their LiveWorkers run its builds.
   */
  async remove(did: string, at: number, signature: Uint8Array): Promise<{ removed: number } | { error: string; message: string; status: number }> {
    const sql = this.ctx.storage.sql;
    const records = sql.exec(`SELECT record FROM bundles`).toArray().map((r) => JSON.parse(r.record as string) as Deployed);
    // The DID's keys as its document lists them now, as for an upload; never keys seen on stored builds, which anyone's
    // upload can bring, and no cached list when the document doesn't answer.
    const ok = Math.abs(Date.now() - at) <= PROOF_MS && (await signedByDid(did, removalProof(did, at), signature, didFetcher(this.env, this.ctx.exports)));
    if (!ok) return { error: "no-proof", message: "Sign the removal, now, with a key the app's DID lists.", status: 403 };
    if ((sql.exec(`SELECT count(*) AS n FROM rooms`).one().n as number) > 0) return { error: "in-use", message: "This app has files in the cloud, whose LiveWorkers run its builds.", status: 409 };
    const head = this.published()[0];
    if (head?.build !== undefined) this.ctx.storage.kv.put("store-floor", Math.max(head.build, this.ctx.storage.kv.get<number>("store-floor") ?? 0));
    this.ctx.storage.kv.delete("store-feed");
    this.#feedChanged(did);
    for (const { bundleHash: hash } of records) {
      await this.env.BUNDLES.delete(bundleObject(did, hash));
      sql.exec(`DELETE FROM chunks WHERE hash = ?`, hash);
      sql.exec(`DELETE FROM bundles WHERE hash = ?`, hash);
    }
    log("store-removed", { app: did, n: records.length });
    return { removed: records.length };
  }

  /**
   * The store is full: deletes the lowest builds no LiveWorker of the app
   * runs or waits to approve (each one, in Trash too, is asked), down to
   * BUNDLES_AFTER_PRUNE, so
   * an app that ships often keeps taking new builds. The newest
   * BUNDLES_KEPT_NEWEST always stay. Nothing is deleted when a LiveWorker
   * didn't answer, or when another put made the room meanwhile.
   */
  async #makeRoom(did: string): Promise<void> {
    const sql = this.ctx.storage.sql;
    const inUse = new Set<string>();
    const rooms = sql.exec(`SELECT class, name FROM rooms`).toArray();
    try {
      for (let i = 0; i < rooms.length; i += 8) {
        const hashes = await Promise.all(
          rooms.slice(i, i + 8).map((r): Promise<string[]> => {
            const target: InstanceTarget = { kind: "actor", className: r.class as string, name: r.name as string, path: "/" };
            return this.ctx.exports.AppRunner.getByName(instanceName(did, target)).platformBundlesInUse();
          }),
        );
        for (const h of hashes.flat()) inUse.add(h);
      }
      // The App Store's feed lists these.
      for (const u of this.published()) inUse.add(u.hash);
    } catch (e) {
      log("bundle-prune-error", { app: did, message: e instanceof Error ? e.message : String(e) });
      return;
    }
    if (!this.#full()) return;
    const bundles = sql
      .exec(`SELECT hash, record FROM bundles`)
      .toArray()
      .map((r) => ({ hash: r.hash as string, release: releaseOf(JSON.parse(r.record as string) as Deployed) }))
      .sort((a, b) => compareReleases(a.release, b.release));
    const old = bundles.slice(0, Math.max(0, bundles.length - BUNDLES_KEPT_NEWEST)).filter((b) => !inUse.has(b.hash));
    const go = old.slice(0, Math.max(0, bundles.length - BUNDLES_AFTER_PRUNE));
    for (const b of go) {
      await this.env.BUNDLES.delete(bundleObject(did, b.hash));
      sql.exec(`DELETE FROM chunks WHERE hash = ?`, b.hash);
      sql.exec(`DELETE FROM bundles WHERE hash = ?`, b.hash);
    }
    if (go.length) log("bundles-pruned", { app: did, n: go.length, builds: go.map((b) => releaseLabel(b.release)) });
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const did = url.searchParams.get("did") ?? "";
    // A bundle whole (/put, ?publish for the store), or in parts (/parts: its first bytes start an upload, ?hash ends one); with
    // ?publish, into the App Store's feed too.
    if (request.method === "POST" && (url.pathname === "/put" || url.pathname === "/parts")) {
      const publish = url.searchParams.has("publish");
      const hash = url.searchParams.get("hash");
      const parts = url.pathname === "/parts";
      const body = parts && hash ? undefined : await readRequestCapped(request, parts ? MAX_HEAD : BUNDLE_MAX_BYTES);
      if (body === undefined && !(parts && hash)) return fail("too-big", parts ? "Send only the bundle's first bytes: its integrity block." : "The bundle is over 32 MB: send it in parts.", 413);
      const q = url.searchParams;
      let signature: Uint8Array | undefined;
      try {
        signature = fromBase64(q.get("sig") ?? "");
      } catch {
        /* no proof */
      }
      const proof = signature?.length ? { at: Number(q.get("at")), signature } : undefined;
      // Into the App Store, the sender holds a key the DID lists now (partsProof over the bundle's size and hash, within PROOF_MS).
      const proven = async (size: number, hash: string) => {
        if (!proof || Math.abs(Date.now() - proof.at) > PROOF_MS) return false;
        for (const text of partsProofs(did, size, hash, proof.at)) {
          if (await signedByDid(did, text, proof.signature, didFetcher(this.env, this.ctx.exports))) return true;
        }
        return false;
      };
      // A bundle sent whole: its hash as its signed list names it (no list: the put refuses it anyway).
      const wholeHash = async (bytes: Uint8Array) => {
        try {
          return hex((await wholeHead(bytes)).list.wbn);
        } catch {
          return "";
        }
      };
      try {
        if (parts && !hash) return json(await this.beginParts(body!, Number(q.get("size")), did, publish ? "" : (q.get("by") ?? ""), proof));
        let record: Deployed;
        if (parts) {
          const etags = (await jsonBody(request)) as unknown;
          if (!HASH.test(hash!) || !Array.isArray(etags) || etags.some((e) => typeof e !== "string")) return fail("bad-request", "Send the parts' etags, in order.", 400);
          record = await this.putParts(did, hash!, q.get("upload") ?? undefined, etags as string[], { frontendOnly: publish, list: publish, proven: () => proven(Number(q.get("size")), hash!), by: publish ? "" : (q.get("by") ?? "") });
        } else {
          if (publish && !(await proven(body!.length, await wholeHash(body!)))) return fail("no-proof", "Sign the upload with the app's key, now (pnpm app publish does).", 403);
          record = await this.put(body!, did, { frontendOnly: publish, list: publish });
        }
        if (publish) return json(this.#list(record, did));
        return json({ hash: record.bundleHash, version: record.version, build: record.build });
      } catch (e) {
        if (e instanceof DeployError) return fail(e.code, e.message, e.status);
        return fail("deploy", e instanceof Error ? e.message : String(e), 400);
      }
    }
    return fail("not-found", "Not found", 404);
  }

  /** Records a new LiveWorker's owner; false over the per-user quota. */
  claimLiveWorker(className: string, name: string, owner: string): boolean {
    const sql = this.ctx.storage.sql;
    const held = sql.exec(`SELECT owner FROM rooms WHERE class = ? AND name = ?`, className, name).toArray()[0];
    if (held) return held.owner === owner;
    const n = sql.exec(`SELECT count(*) AS n FROM rooms WHERE owner = ? AND deleted IS NULL`, owner).one().n as number;
    if (n >= LIMITS.liveWorkersPerUser) return false;
    sql.exec(`INSERT INTO rooms (class, name, owner, updated) VALUES (?, ?, ?, ?)`, className, name, owner, Date.now());
    return true;
  }
}

// --- Inbox: notifications for one user (Web Push is a follow-up)

export interface Notice {
  app: string;
  title: string;
  body?: string;
  at: number;
}

/**
 * A share waiting on its person (#membersCall): the file, who shared it, as what, and until when. It gives no access
 * until they accept it in Home; declined, withdrawn or past INVITE_MS, it is gone for both sides.
 */
export interface Invite {
  app: string;
  id: string;
  role: GrantRole;
  by: string;
  byName?: string;
  title?: string;
  at: number;
  expiresAt: number;
}

export class Inbox extends DurableObject<Env> {
  /** Puts an invite in, in place of one for the same file. */
  addInvite(i: Invite) {
    const rest = this.invites().filter((x) => !(x.app === i.app && x.id === i.id));
    this.ctx.storage.kv.put("invites", [i, ...rest].slice(0, 200));
  }
  removeInvite(app: string, id: string) {
    const all = this.ctx.storage.kv.get<Invite[]>("invites") ?? [];
    const rest = all.filter((x) => !(x.app === app && x.id === id));
    if (rest.length !== all.length) this.ctx.storage.kv.put("invites", rest);
  }
  /** The invites still open, newest first. */
  invites(): Invite[] {
    const now = Date.now();
    return (this.ctx.storage.kv.get<Invite[]>("invites") ?? []).filter((x) => x.expiresAt > now);
  }
  add(n: Notice) {
    const list = [n, ...(this.ctx.storage.kv.get<Notice[]>("list") ?? [])].slice(0, 100);
    this.ctx.storage.kv.put("list", list);
  }
  list(): Notice[] {
    return this.ctx.storage.kv.get<Notice[]>("list") ?? [];
  }
  /** The apps the user has LiveWorkers of here (ShellEntry GET /actors reads them): noted when they list or make one. */
  noteApp(did: string) {
    const apps = this.apps();
    if (!apps.includes(did)) this.ctx.storage.kv.put("apps", [...apps, did].slice(-LIMITS.appsPerUser));
  }
  apps(): string[] {
    return this.ctx.storage.kv.get<string[]>("apps") ?? [];
  }
  /** The person's name and avatar as accounts last gave them (ShellEntry, on each app token). No email is kept. */
  setProfile(p: Profile) {
    const prev = this.ctx.storage.kv.get<Profile>("profile");
    if (prev?.name !== p.name || prev?.image !== p.image) this.ctx.storage.kv.put("profile", p);
  }
  profile(): Profile | null {
    return this.ctx.storage.kv.get<Profile>("profile") ?? null;
  }
}

// --- Drive: one person's file tree here (drive.ts). The AppStores stay the truth for which files exist.

export class Drive extends DurableObject<Env> {
  #tree = new Tree(this.ctx.storage.sql);
  list() {
    return this.#tree.list();
  }
  /** A file they just made: named after its app (or what its maker asked for), the first free name at the top. */
  add(app: string, id: string, base: string, folder: string = ROOT): DriveFile {
    return this.#tree.add(app, id, base, Date.now(), folder);
  }
  /** Files' names and paths (folders' names, then the file's), for someone they're shared with. */
  names(ids: { app: string; id: string }[]): ((DriveFile & { path?: string[] }) | null)[] {
    return ids.map((f) => {
      const d = this.#tree.get(f.app, f.id);
      const path = this.#tree.pathOf(f.app, f.id);
      return d ? { ...d, ...(path ? { path } : {}) } : null;
    });
  }
  resolve(segments: string[]) {
    return this.#tree.resolve(segments) ?? null;
  }
  /** The file a URL path reaches and the path inside it (drive.ts locate): a resource an agent names (workers/cloud/oauth.ts). */
  locate(segments: string[]) {
    return this.#tree.locate(segments) ?? null;
  }
  trash(app: string, id: string) {
    this.#tree.trash(app, id, Date.now());
  }
  restore(app: string, id: string) {
    return this.#tree.restore(app, id) ?? null;
  }
  forget(app: string, id: string) {
    this.#tree.forget(app, id);
  }
  /** One change a person (or their app) asked for; a DriveError comes back as { error } so it crosses RPC whole. */
  change(op: DriveOp): { file?: DriveFile; folder?: Folder; error?: { code: string; message: string; status: number } } {
    try {
      const t = this.#tree;
      switch (op.op) {
        case "rename":
          return { file: t.rename(op.app, op.id, op.name, { auto: op.auto === true }) };
        case "move":
          return { file: t.move(op.app, op.id, op.folder) };
        case "mkdir":
          return { folder: t.mkdir(op.name, op.parent, Date.now()) };
        case "folder":
          return { folder: t.updateFolder(op.id, { name: op.name, parent: op.parent }) };
        case "rmdir":
          t.rmdir(op.id);
          return {};
      }
    } catch (e) {
      if (e instanceof DriveError) return { error: { code: e.code, message: e.message, status: e.status } };
      throw e;
    }
  }
}

type DriveOp =
  | { op: "rename"; app: string; id: string; name: unknown; auto?: boolean }
  | { op: "move"; app: string; id: string; folder: string }
  | { op: "mkdir"; name: unknown; parent: string }
  | { op: "folder"; id: string; name?: unknown; parent?: string }
  | { op: "rmdir"; id: string };

// --- Directory: handles (handles.ts). One for the host ("all").

export class Directory extends DurableObject<Env> {
  #dir = new HandleDirectory(this.ctx.storage.sql);
  claim(user: string, suggested: string | undefined): string {
    return this.#dir.claim(user, suggested, Date.now());
  }
  handleOf(user: string): string | null {
    return this.#dir.handleOf(user);
  }
  userOf(handle: string): string | null {
    return this.#dir.userOf(handle);
  }
  noteMembership(user: string, m: Membership): void {
    this.#dir.noteMembership(user, m, Date.now());
  }
  memberNow(user: string, extraMembers: string): boolean | undefined {
    return this.#dir.memberNow(user, extraMembers);
  }
  membershipAt(user: string): number | null {
    return this.#dir.membershipAt(user);
  }
  sameOrg(a: string, b: string): boolean {
    return this.#dir.sameOrg(a, b);
  }
  /** The handles of those of `users` who have one: the Share sheet shows each person's. */
  handlesOf(users: string[]): Record<string, string> {
    const out: Record<string, string> = {};
    for (const u of users.slice(0, 500)) {
      const h = this.#dir.handleOf(u);
      if (h) out[u] = h;
    }
    return out;
  }
  set(user: string, handle: unknown): { handle?: string; error?: { code: string; message: string; status: number } } {
    try {
      return { handle: this.#dir.set(user, handle, Date.now()) };
    } catch (e) {
      if (e instanceof HandleError) return { error: { code: e.code, message: e.message, status: e.status } };
      throw e;
    }
  }
}

// --- Workspace: one person's workspace MCP server (workspace.ts)

/** A workspace agent as the person's own pages list it: the grant (no secrets) and the files attached to it. */
type WorkspaceAgent = ReturnType<AgentGrants["list"]>[number] & { files: Attachment[] };

/** The files with an agent of theirs a person's Workspace keeps pointers to, for the Accounts page. */
const FILE_AGENTS = 200;

/**
 * One person's workspace: the agents they let in at <handle>/mcp (workers/cloud/agents.ts grants, kept as a file keeps its
 * own, every one theirs) and the files attached to each before attaching went. Each attachment names the grant linked on
 * that file, which the file checks on every forward; ending an agent here ends those too.
 */
export class Workspace extends DurableObject<Env> {
  /**
   * The webhook relays this person made (relay.ts), by id: false, and none noted, when they have RELAY_LIMITS.perAccount
   * already. A relay that expires or is removed drops itself (relayGone).
   */
  async relayMade(id: string): Promise<boolean> {
    const kv = this.ctx.storage.kv;
    const counted = () => [...kv.list<number>({ prefix: "relay:" })].map(([k, at]) => ({ id: k.slice("relay:".length), at }));
    if (counted().length >= RELAY_LIMITS.perAccount) {
      // Full: only live relays count. One whose relayGone never came (its cleanup failed) gives its place back here. A
      // place taken in the last minute is a relay still being made (relayRoute takes it before create()): it stays.
      for (const { id: old, at } of counted()) {
        if (Date.now() - at < 60_000) continue;
        const live = await (this.ctx.exports.HookRelay.getByName(old) as unknown as { live(): Promise<boolean> }).live().catch(() => true);
        if (!live) kv.delete(`relay:${old}`);
      }
      if (counted().length >= RELAY_LIMITS.perAccount) return false;
    }
    kv.put(`relay:${id}`, Date.now());
    return true;
  }
  relayGone(id: string): void {
    this.ctx.storage.kv.delete(`relay:${id}`);
  }

  #grants() {
    return new AgentGrants(this.ctx.storage.kv);
  }
  #files() {
    return new WorkspaceFiles(this.ctx.storage.kv);
  }

  /**
   * The files this person let an agent into (the consent page's or the device page's Allow, ShellEntry decide): which
   * file and which grant, so the Accounts page can list their agents there and end them. Only a pointer: each file
   * keeps its grant and answers for it (AppRunner platformAgentOf). At most FILE_AGENTS, the oldest go.
   */
  noteFileAgent(n: { app: string; lw: string; grant: string }) {
    const kv = this.ctx.storage.kv;
    kv.put(`fileagent:${n.app}\n${n.lw}\n${n.grant}`, { ...n, at: Date.now() });
    const all = [...kv.list<{ at: number }>({ prefix: "fileagent:" })].sort((a, b) => a[1].at - b[1].at);
    for (const [k] of all.slice(0, Math.max(0, all.length - FILE_AGENTS))) kv.delete(k);
  }
  fileAgents(): { app: string; lw: string; grant: string }[] {
    return [...this.ctx.storage.kv.list<{ app: string; lw: string; grant: string }>({ prefix: "fileagent:" })].map(([, n]) => ({ app: n.app, lw: n.lw, grant: n.grant }));
  }
  forgetFileAgent(n: { app: string; lw: string; grant: string }) {
    this.ctx.storage.kv.delete(`fileagent:${n.app}\n${n.lw}\n${n.grant}`);
  }

  /** The consent page's Allow, for this Workspace's person. Grants that made room end with their files. */
  async consent(input: { user: string; client: string; name: string; kind: ClientKind; via: "mcp" | "cli"; resource: string; redirect: string; challenge: string }): Promise<{ grant: string; secret: string }> {
    const { evicted, ...made } = await this.#grants().consent({ ...input, role: "owner" });
    for (const g of evicted) await this.#ended(g);
    log("agent-consent", { workspace: true, via: input.via, kind: input.kind });
    return made;
  }

  /** The token endpoint's authorization_code grant: the person's own workspace, so their role is the owner's. */
  async redeem(input: { grant: string; secret: string; client: string; redirect: unknown; verifier: unknown; resource?: string }): Promise<{ user: string; via: "mcp" | "cli"; resource: string; refresh: string } | AgentRefusal> {
    const r = await this.#grants().redeem({ ...input, roleOf: () => "owner" });
    if (isRefusal(r)) {
      if (r.revoked) await this.#ended(r.revoked);
      return { error: r.error, description: r.description };
    }
    return { user: r.grant.user, via: r.grant.via === "cli" ? "cli" : "mcp", resource: r.grant.resource, refresh: r.refresh };
  }

  async refresh(input: { grant: string; secret: string; client: string; resource?: string }): Promise<{ user: string; via: "mcp" | "cli"; resource: string; refresh: string } | AgentRefusal> {
    const r = await this.#grants().refresh({ ...input, roleOf: () => "owner" });
    if (isRefusal(r)) {
      if (r.revoked) await this.#ended(r.revoked);
      return { error: r.error, description: r.description };
    }
    return { user: r.grant.user, via: r.grant.via === "cli" ? "cli" : "mcp", resource: r.grant.resource, refresh: r.refresh };
  }

  /** RFC 7009 with one of the grant's tokens as proof (workers/cloud/agents.ts revokeWith). True when one went. */
  async revokeWith(grant: string, client: string, proof: { secret: string } | { verified: true }): Promise<boolean> {
    const g = await this.#grants().revokeWith(grant, client, proof);
    if (!g) return false;
    await this.#ended(g);
    return true;
  }

  /**
   * A workspace token's grant (AppEntry #asWorkspace): live, this person's, this client's, for exactly this resource.
   * Answers the files attached to it, or null.
   */
  check(grant: string, user: string, client: string, resource: string): { files: Attachment[] } | null {
    const g = this.#grants().check(grant, user, client, resource);
    return g ? { files: this.#files().list(g.id) } : null;
  }

  /** The person's agents here and their files (their own pages: ShellEntry /workspace). */
  agents(): WorkspaceAgent[] {
    const files = this.#files();
    return this.#grants()
      .list()
      .map((g) => ({ ...g, files: files.list(g.id) }));
  }

  /**
   * The person ends an agent: its tokens are refused from the next request on, and its files' linked grants end.
   */
  async revoke(id: string): Promise<boolean> {
    const g = this.#grants().revoke(id);
    if (!g) return false;
    await this.#ended(g);
    return true;
  }

  /** The agent a person attaches a file to: a live, redeemed grant here, or undefined. */
  agent(id: string): { id: string; client: string; name: string; kind: ClientKind; resource: string } | undefined {
    const g = this.#grants().list().find((a) => a.id === id);
    return g && { id: g.id, client: g.client, name: g.name, kind: g.kind, resource: g.resource };
  }

  /** Takes a file off an agent: answers it, for the caller to end its linked grant. */
  detach(id: string, app: string, lw: string): Attachment | undefined {
    return this.#files().detach(id, app, lw);
  }

  /**
   * Whether the grant a file holds for this workspace (`grant`, linked from workspace grant `id`) still hangs on
   * something: that agent here, live, with that file attached through that very grant. A file whose unlink never
   * reached it (#ended, a detach) asks when it lists its agents, and ends the link when it doesn't.
   */
  holds(id: string, app: string, lw: string, grant: string): boolean {
    if (!this.agent(id)) return false;
    return this.#files()
      .list(id)
      .some((a) => a.app === app && a.id === lw && a.grant === grant);
  }

  /** An agent's grant ended: so do the grants linked on its files (best effort; each is usable only through it). */
  async #ended(g: AgentGrant) {
    log("agent-revoked", { workspace: true, via: g.via });
    const files = this.#files().drop(g.id);
    for (const f of files) await unlinkFile(this.ctx.exports, f, g.id);
  }
}

/** Ends the grant a workspace agent's attachment links on its file. */
async function unlinkFile(exports: any, f: Pick<Attachment, "app" | "id" | "grant">, workspaceGrant: string) {
  const ref = parseLiveWorkerId(f.id);
  if (!ref || ref.host !== "cloud") return;
  await exports.AppRunner.getByName(instanceName(f.app, { className: ref.name, name: ref.key }))
    .platformAgentUnlink({ app: f.app, className: ref.name, grant: f.grant, workspace: workspaceGrant })
    .catch((e: unknown) => log("workspace-unlink-error", { message: e instanceof Error ? e.message : String(e) }));
}

/** What appOS knows of a person besides their id: a display name and an avatar URL. Never an email. */
export interface Profile {
  name?: string;
  image?: string;
}

// --- AI: each user's own key and per-app spend limits (ai-account.ts)

const REFUSALS: Record<string, (limit?: number | null) => Refusal> = {
  ask: () => ({ status: 403, type: "invalid_request_error", code: "ask", message: "The user hasn't allowed AI for this app yet. appOS is asking them." }),
  denied: () => ({ status: 403, type: "invalid_request_error", code: "denied", message: "AI is turned off for this app. The user can turn it on in appOS Settings." }),
  "no-key": () => ({ status: 403, type: "invalid_request_error", code: "no-key", message: NO_KEY_MESSAGE }),
  "over-limit": (limit) => ({ status: 429, type: "rate_limit_exceeded", code: "over-limit", message: overLimitMessage(limit ?? null) }),
};

/**
 * One user's call for one app: their policy and key, its hold while it runs, and its spend after. `waitUntil` is the
 * request's: a call the client walked away from ends after its response is gone, and is still charged.
 */
function aiBudget(exports: any, user: string, app: string, waitUntil: (p: Promise<unknown>) => void): CallBudget {
  const account = exports.AiAccount.getByName(user);
  let hold = 0;
  return {
    async authorize(cost) {
      const r: { apiKey: string; maxOutputTokens: number; held: number } | { refused: string; limit?: number | null } = await account.begin(app, cost);
      if (!("apiKey" in r)) return REFUSALS[r.refused](r.limit);
      hold = r.held;
      return { apiKey: r.apiKey, maxOutputTokens: r.maxOutputTokens };
    },
    async end(micros) {
      const ended: Promise<void> = account.end(app, hold, micros);
      waitUntil(ended);
      await ended;
    },
  };
}

// --- What app code may reach

/**
 * globalOutbound for app code: https to the hosts its appos.network lists, or to any public host ("public").
 * An app server's (props.user, the signed-in caller) also reaches appOS's AI gateway: requests to
 * the Vercel AI Gateway host with appOS's key (workers/cloud/ai.ts).
 */
export class Gateway extends WorkerEntrypoint<Env> {
  async fetch(request: Request): Promise<Response> {
    const { allow, app, user } = this.ctx.props as { allow: Network; app: string; user?: string };
    const url = new URL(request.url);
    if (user && isApposGatewayCall(request)) {
      const res = await gatewayResponse(request, aiBudget(this.ctx.exports, user, app, (p) => this.ctx.waitUntil(p)));
      log("ai", { app, status: res.status, model: request.headers.get("ai-language-model-id") });
      return res;
    }
    // The rules (workers/cloud/egress.ts): a listed host, or any for "public"; never the platform, a private name, or a
    // name that resolves to a private address. Backends reach appOS services only through env.appos (bindings).
    const verdict = await checkEgress(url, allow);
    if (!verdict.ok) {
      log("egress-blocked", { app, host: url.hostname, why: verdict.reason });
      return new Response(verdict.message, { status: verdict.status });
    }
    // Redirects come back to the app, whose next fetch passes here again, so each hop is checked. Only the checked URL,
    // the method, headers and body go out: never the request's cf options (resolveOverride, cache keys), which would
    // send it somewhere or keep it in a way the check never saw.
    const headers = new Headers(request.headers);
    for (const name of [...headers.keys()]) if (name.startsWith("cf-")) headers.delete(name);
    const body = request.method === "GET" || request.method === "HEAD" ? undefined : request.body;
    return fetch(url, { method: request.method, headers, body, redirect: "manual" });
  }
}

/**
 * Collects app code's console output into Workers Logs, and an `app-invocation` line for each invocation that hit a
 * limit, threw or came near the CPU limit (workers/cloud/invocation-log.ts).
 */
export class Tail extends WorkerEntrypoint<Env> {
  async tail(events: ({ logs?: { level: string; message: unknown }[]; exceptions?: { message: string }[] } & TracedInvocation)[]) {
    const { app } = this.ctx.props as { app: string };
    for (const e of events) {
      const route = routeOf(e.event);
      for (const l of e.logs ?? []) {
        // An app's console.error is an `app-error` line, with its words and route, which error reports read. Its text is
        // one string: Workers Logs takes a line's `level` and `message` fields as its own, and an array message read as none.
        if (l.level === "error") log("app-error", { app, message: logText(l.message), ...(route && { route }) });
        else log("app-log", { app, level: l.level, message: logText(l.message) });
      }
      for (const x of e.exceptions ?? []) log("app-exception", { app, message: x.message, ...(route && { route }) });
      const invocation = invocationLine(e, LIMITS.cpuMs);
      if (invocation) log("app-invocation", { app, ...invocation });
    }
  }
}

/** env.appos's link back to its instance: props name the instance, so app code can't name another. */
export class InstanceApi extends WorkerEntrypoint<Env> {
  #runner() {
    return this.ctx.exports.AppRunner.getByName((this.ctx.props as { name: string }).name);
  }
  schedule(at: number, data: unknown, options?: unknown) {
    return this.#runner().platformSchedule(at, data, options);
  }
  cancelSchedule(id: string) {
    return this.#runner().platformCancel(id);
  }
  notify(message: unknown) {
    return this.#runner().platformNotify(message);
  }
  members() {
    return this.#runner().platformMembers();
  }
  profiles() {
    return this.#runner().platformProfiles();
  }
  people() {
    return this.#runner().platformPeople();
  }
  webhookUrl() {
    return this.#runner().platformWebhookUrl();
  }
  connections(ticket: unknown, op: unknown, input: unknown) {
    return this.#runner().platformConnections(ticket, op, input);
  }
  hostCall(name: unknown, payload: unknown, ticket: unknown) {
    return this.#runner().platformHostCall(name, payload, ticket);
  }
  signUrl(path: unknown, options: unknown) {
    return this.#runner().platformSignUrl(path, options);
  }
  blobPut(key: unknown, bytes: ArrayBuffer, options: unknown) {
    return this.#runner().platformBlobPut(key, bytes, options);
  }
  blobHead(key: unknown) {
    return this.#runner().platformBlobHead(key);
  }
  blobPart(key: unknown, n: unknown) {
    return this.#runner().platformBlobPart(key, n);
  }
  blobDelete(key: unknown) {
    return this.#runner().platformBlobDelete(key);
  }
  blobList(options: unknown) {
    return this.#runner().platformBlobList(options);
  }
}

// --- AppRunner: the supervisor of one instance


/** What AppEntry tells the supervisor about a request it verified. */
export interface Call {
  app: string;
  user: string;
  /** Its call may also be "_create": AppEntry's, never a client path. */
  target: InstanceTarget;
  client: { version?: string; build?: number; hash?: string };
  /** The caller's name and avatar, from their app token. */
  profile?: Profile;
  /** "cli": the token was minted for a CLI (no bundle of its own; the running build serves it). */
  via?: "cli";
  /** A request from the open web: no user, no token (AppEntry #atAddress). */
  open?: true;
  /**
   * A GET or HEAD at a signed URL (AppEntry #atAddress): no user, no token; the
   * signature the LiveWorker asked for lets it in. `exp` is its expiry (epoch seconds), when an event stream ends;
   * `grant`, the open-web grant it was signed under (its `at`), which must still be the file's.
   */
  signed?: { exp: number; grant: number };
  /**
   * An agent's file token at the file's address (AppEntry #atAddress): the grant it came from, and its
   * aud. `gitPush`: git's push at the repository (POST …/<name>.git/git-receive-pack), whose body may be as large as
   * the build declares for git. `workspace`: the workspace's forward for that workspace grant (AppEntry #asWorkspace),
   * through the grant it linked here; `resource` is then the workspace's.
   */
  agent?: { grant: string; client: string; role: Role; resource: string; exp: number; gitPush?: true; workspace?: string };
}



// --- AppEntry: requests an app made through its backend handle (through the dashboard worker)

const HASH = /^[0-9a-f]{128}$/;

/** x-appos-client-version: the display version, percent-encoded by the shell (dot-numbers pass unchanged). */
function clientVersion(raw: string): string | undefined {
  let v: string;
  try {
    v = decodeURIComponent(raw);
  } catch {
    return undefined;
  }
  return isDisplayVersion(v) ? v : undefined;
}

/** x-appos-client-build: a positive integer in decimal. */
function clientBuild(raw: string): number | undefined {
  return /^[1-9][0-9]{0,9}$/.test(raw) ? parseBuild(Number(raw)) : undefined;
}

/**
 * What an Authorization header carries at a file's address. Only one well-formed credential counts as a sign-in: an
 * appOS file token as `Bearer <token>` or as git's Basic password or user (`appos git-credential`), or a workspace
 * token as `Bearer <token>` or in Basic (the workspace refuses it anywhere but its own paths). Any other bearer is
 * "refused", and so is anything that carries one of appOS's tokens or an accounts one, however it is written
 * (another scheme, a tab, two headers joined, `Bearer <token>` as a Basic password, base64url: token.ts jwtsIn),
 * since the rest (undefined: an app's own Basic login, CodeStorage's git tokens) reaches an app its owner opened to
 * the web as it came. `issuers`: whose JWTs are the platform's (isPlatformJwt).
 */
function credentialOf(auth: string | null, issuers: ReadonlySet<string>): { kind: "appos" | "workspace"; token: string } | { kind: "refused" } | undefined {
  if (auth === null) return undefined;
  const one = /^([A-Za-z]+) ([^\s,]+)$/.exec(auth);
  const scheme = one?.[1]!.toLowerCase();
  const signIn = (token: string) => {
    const type = peekTokenType(token);
    return type === FILE_TOKEN_TYPE ? ({ kind: "appos", token } as const) : type === WORKSPACE_TOKEN_TYPE ? ({ kind: "workspace", token } as const) : undefined;
  };
  if (one && scheme === "bearer") {
    const value = one[2]!;
    const known = signIn(value);
    if (known) return known;
  } else if (one && scheme === "basic") {
    let decoded: string | undefined;
    try {
      decoded = new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(atob(one[2]!), (c) => c.charCodeAt(0)));
    } catch {
      decoded = undefined;
    }
    const colon = decoded?.indexOf(":") ?? -1;
    if (decoded !== undefined && colon >= 0) {
      const [user, password] = [decoded.slice(0, colon), decoded.slice(colon + 1)];
      // The token is one of the two, whole; the other carries none of appOS's.
      for (const [token, rest] of [
        [password, user],
        [user, password],
      ]) {
        const known = signIn(token!);
        if (known && !carriesPlatformToken(rest!, issuers)) return known;
      }
    }
  }
  // A platform token here, or any other bearer, is never an app's: the open web's sign-in is git's Basic.
  if (carriesPlatformToken(auth, issuers) || /^\s*bearer\b/i.test(auth)) return { kind: "refused" };
  return undefined;
}

/**
 * Whether anything else a request at an address carries, which app code would see (its query, its headers but
 * Authorization, which credentialOf reads), holds one of appOS's tokens or an accounts one.
 */
function carriesPlatformElsewhere(request: Request, url: URL, issuers: ReadonlySet<string>): boolean {
  if (url.search && carriesPlatformToken(safeDecode(url.search), issuers)) return true;
  for (const [k, v] of url.searchParams) if (carriesPlatformToken(`${k} ${v}`, issuers)) return true;
  for (const [k, v] of request.headers) if (k.toLowerCase() !== "authorization" && carriesPlatformToken(v, issuers)) return true;
  return false;
}

/** Whose JWTs are the platform's (isPlatformJwt): app tokens' issuer, this deployment's origins, and accounts. */
function platformIssuers(env: Env): ReadonlySet<string> {
  return new Set([TOKEN_ISSUER, ...shellOrigins(env), ...(env.AUI_ISSUER ? [env.AUI_ISSUER] : [])].map((i) => i.replace(/\/+$/, "")));
}

/** A path segment's DID, or undefined when it isn't one (a broken escape included: a 400, not a throw). */
function didIn(segment: string): string | undefined {
  const did = safeDecode(segment);
  return parseDid(did) ? did : undefined;
}

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

export class AppEntry extends WorkerEntrypoint<Env> {
  async fetch(request: Request): Promise<Response> {
    // Every answer here is app code's or carries it: none sets a cookie at appOS's origin (cookies.ts).
    return withoutCookies(await leaving(request, () => this.#answer(request), () => streamedOn.has(request)));
  }

  async #answer(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (!url.pathname.startsWith(API_PREFIX)) return fail("not-found", "Not found", 404);
    if (url.pathname === `${API_PREFIX}health`) return json({ ok: true });
    if (url.pathname.startsWith(`${API_PREFIX}at/`)) return this.#atAddress(request, url);
    const token = bearerOf(request);
    if (!token) return signedOut();
    const { verifying } = await platformKeys(this.ctx.exports);
    let claims;
    try {
      claims = await verifyAppToken(token, [verifying]);
    } catch (e) {
      return fail("bad-token", e instanceof TokenError ? e.message : "bad token", 401);
    }
    try {
      await checkShell(request, claims, shellOrigins(this.env));
    } catch (e) {
      return fail("wrong-origin", e instanceof OriginError ? e.message : "wrong origin", 403);
    }
    const target = parseTarget(url.pathname);
    if (!target) return fail("not-found", "No such cloud path.", 404);
    if (target.kind === "whoami") return json({ user: claims.sub, app: claims.aud });
    if (target.kind === "actors") {
      if (request.method !== "GET") return fail("method", "GET.", 405);
      const liveWorkers: ReturnType<AppStore["liveWorkersOf"]> = await this.ctx.exports.AppStore.getByName(claims.aud).liveWorkersOf(claims.sub);
      // So the user's other devices list them without the app (ShellEntry GET /actors).
      if (liveWorkers.length) await this.ctx.exports.Inbox.getByName(claims.sub).noteApp(claims.aud);
      // Whose a shared one is stays the shell's (it names the file from their Drive).
      return json({ actors: liveWorkers.map(({ owner: _, ...a }) => a) });
    }
    if (target.kind === "trash") {
      if (request.method !== "GET") return fail("method", "GET.", 405);
      return json({ actors: await this.ctx.exports.AppStore.getByName(claims.aud).trashOf(claims.sub) });
    }
    if (Number(request.headers.get("content-length")) > LIMITS.requestBytes) {
      return fail("too-big", "Request bodies are capped at 1 MB.", 413);
    }
    const version = clientVersion(request.headers.get("x-appos-client-version") ?? url.searchParams.get("appos_v") ?? "");
    const build = clientBuild(request.headers.get("x-appos-client-build") ?? url.searchParams.get("appos_b") ?? "");
    const hash = request.headers.get("x-appos-client-hash") ?? url.searchParams.get("appos_h") ?? "";
    // The platform's, as the x-appos-client-* headers are (forwardedHeaders): app code never sees them in its URL.
    url.search = withoutParams(url.search, CLIENT_PARAMS);
    if (target.kind === "server") return this.#server(request, url, claims, hash, target.path);
    let instance: InstanceTarget;
    if (target.kind === "create") {
      // A new LiveWorker in the cloud with a fresh key, owned by the caller.
      if (request.method !== "POST") return fail("method", "POST.", 405);
      const record: Deployed | null = HASH.test(hash) ? await this.ctx.exports.AppStore.getByName(claims.aud).get(hash) : null;
      if (!record) return fail("bundle-unknown", "Upload this bundle to the cloud first.", 409, { hash });
      if (!record.backend?.classes.includes(target.className)) {
        return fail("no-class", `This app declares no LiveWorker ${target.className}.`, 404);
      }
      // ?home: the user's home file of this app, the one there is or a new one (marked once it exists).
      if (url.searchParams.has("home")) {
        const home = await this.ctx.exports.AppStore.getByName(claims.aud).homeOf(claims.sub);
        if (home) return json({ id: liveWorkerId({ host: "cloud", name: home.className, key: home.name }), name: home.className, role: "owner", home: true });
      }
      instance = { kind: "actor", className: target.className, name: randomId(16), call: "_create", path: "/" };
      // Its Drive entry first, named after its app or what New was told (?name=), in ?folder= (the top when absent or
      // gone): a Drive that fails then fails the create before any file exists, so no file is ever left unnamed.
      const id = liveWorkerId({ host: "cloud", name: instance.className, key: instance.name });
      try {
        await this.ctx.exports.Drive.getByName(claims.sub).add(claims.aud, id, baseName(url.searchParams.get("name"), instance.className), url.searchParams.get("folder") ?? ROOT);
      } catch {
        log("drive-add-failed", { app: claims.aud });
        return fail("drive-unavailable", "Couldn't make the file. Try again.", 503);
      }
    } else instance = target;
    const call: Call = {
      app: claims.aud,
      user: claims.sub,
      target: instance,
      client: {
        ...(version !== undefined ? { version } : {}),
        ...(build !== undefined ? { build } : {}),
        ...(HASH.test(hash) ? { hash } : {}),
      },
      ...(claims.name || claims.img ? { profile: { name: claims.name, image: claims.img } } : {}),
      ...(claims.via === "cli" ? { via: "cli" as const } : {}),
    };
    // Nothing the frame sent about identity reaches the app.
    const headers = forwardedHeaders(request);
    headers.set("x-appos-call", JSON.stringify(call));
    // No file after all (the runner wrote no room): its Drive entry goes, so the name is free again.
    const unmake = async () => {
      if (target.kind !== "create") return;
      const made: Role | null = await this.ctx.exports.AppStore.getByName(claims.aud).roleOf(instance.className, instance.name, claims.sub).catch(() => "owner" as const);
      if (made) return;
      await this.ctx.exports.Drive.getByName(claims.sub)
        .forget(claims.aud, liveWorkerId({ host: "cloud", name: instance.className, key: instance.name }))
        .catch(() => log("drive-forget-failed", { app: claims.aud }));
    };
    let res: Response;
    try {
      res = await toRunner(
        () => this.ctx.exports.AppRunner.getByName(instanceName(claims.aud, instance)),
        () => new Request(url, { method: request.method, headers, body: request.body, redirect: "manual" }),
      );
    } catch (e) {
      await unmake();
      throw e;
    }
    if (res.status !== 201) await unmake();
    if (target.kind === "create" && res.ok) await this.ctx.exports.Inbox.getByName(claims.sub).noteApp(claims.aud);
    if (target.kind === "create" && url.searchParams.has("home") && res.status === 201) {
      // Two first opens at once: the one marked first is the home file.
      const home = await this.ctx.exports.AppStore.getByName(claims.aud).setHome(claims.sub, instance.className, instance.name);
      const status = home.name === instance.name ? 201 : 200;
      return json({ id: liveWorkerId({ host: "cloud", name: home.className, key: home.name }), name: home.className, role: "owner", home: true }, status);
    }
    if (res.status === 101 && res.webSocket) {
      const offered = (request.headers.get("sec-websocket-protocol") ?? "").split(",").map((s) => s.trim());
      const h = new Headers(res.headers);
      // The app's backend may pick one of the page's own subprotocols; else the shell's.
      if (offered.includes(APP_PROTOCOL) && !h.get("Sec-WebSocket-Protocol")) h.set("Sec-WebSocket-Protocol", APP_PROTOCOL);
      return new Response(null, { status: 101, webSocket: res.webSocket, headers: h });
    }
    const out = new Response(res.body, res);
    return sealAnswer(out);
  }

  /**
   * A file's address and what is under it: the dashboard sends
   * /<handle>/<folders>/<name>[/<path>] here as /v1/at/<that path>, for any request that isn't a page load. These
   * ways in, never from a page (an Origin, fetch metadata or a cookie is refused before anything is looked up):
   *   - a URL the file signed (#signed), and a workspace agent's token (#asWorkspace);
   *   - an agent's appOS file token (Bearer, or the password of git's Basic): checked here (#asAgent), then the
   *     file's runner checks its grant and stamps the request as it stamps the shell's;
   *   - git's routes at a file its owner opened to the web, with no appOS token: anonymous, Authorization untouched
   *     for the app to check (AppRunner #openWebRequest). Any other bearer never goes there;
   *   - anything else: the 401 with appOS's OAuth challenge (nothingAtAddress), the same whether a file is there or
   *     not, and whatever refused it.
   * Nothing a client sent as x-appos-* goes on.
   */
  async #atAddress(request: Request, url: URL): Promise<Response> {
    const h = request.headers;
    const origin = shellOrigins(this.env)[0] ?? "";
    const pathname = url.pathname.slice(`${API_PREFIX}at`.length);
    const nothing = (invalid = false) => nothingAtAddress(origin, pathname, invalid);
    if (h.get("origin") !== null || h.get("sec-fetch-site") !== null || h.get("cookie") !== null) return nothing();
    // None of appOS's tokens (nor an accounts one) reaches app code in what it sees: the query, or a header.
    const issuers = platformIssuers(this.env);
    if (carriesPlatformElsewhere(request, url, issuers)) return nothing(true);
    // A signed URL: GET or HEAD of the one path it names, nothing else with it.
    if (url.searchParams.has(SIG_PARAM)) return this.#signed(request, url, pathname, origin);
    const credential = credentialOf(h.get("authorization"), issuers);
    if (credential?.kind === "appos") return this.#asAgent(request, url, pathname, credential.token, origin);
    if (credential?.kind === "workspace") return this.#asWorkspace(request, pathname, credential.token, origin);
    if (credential?.kind === "refused" || h.get("upgrade") !== null) return nothing(credential?.kind === "refused");
    const address = parseGitAddress(pathname);
    if (!address || address.segments.length === 0) return nothing();
    const at = await fileAt(this.ctx.exports, address.handle, address.segments);
    if (!at || at.hit.rest.length > 0 || at.ref.host !== "cloud" || !parseDid(at.hit.app)) return nothing();
    const { hit, ref } = at;
    const target: InstanceTarget = { kind: "actor", className: ref.name, name: ref.key, path: address.route };
    const call: Call = { app: hit.app, user: "", target, client: {}, open: true };
    const headers = appHeaders(h, { authorization: true });
    headers.set("x-appos-call", JSON.stringify(call));
    const write = request.method !== "GET" && request.method !== "HEAD";
    if (write) streamedOn.add(request);
    const res: Response = await toRunner(
      () => this.ctx.exports.AppRunner.getByName(instanceName(hit.app, target)),
      () => new Request(url, { method: request.method, headers, body: write ? request.body : null, redirect: "manual" }),
    );
    // Not open, the rate limit, the body limit, no token, a wrong one, someone without a role: one answer.
    if (res.status >= 400 && res.status < 500) {
      await res.body?.cancel().catch(() => {});
      return nothing();
    }
    const out = new Response(res.body, res);
    return sealAnswer(out);
  }

  /**
   * A signed URL at an address. It passes only when every one of these holds; any
   * that doesn't is the address's one answer for nothing, so a probe learns nothing of the file:
   *   - GET or HEAD, no Authorization, no WebSocket, and `appos-sig` the query's one parameter, once;
   *   - the address reaches a file now, and the path under it is one (canonicalPath: no empty or dot segments, none
   *     the platform's);
   *   - the signature, made with this deployment's key for its origin, that file's app and LiveWorker id, this path
   *     in its one spelling, the open-web grant it names and its expiry, verifies;
   *   - it hasn't expired, and expires within the longest lifetime.
   * It reaches the file's runner with no user (Call.signed), which lets it in only under that same grant and forwards
   * it to the app's fetch() at the canonical path, without the signature.
   */
  async #signed(request: Request, url: URL, pathname: string, origin: string): Promise<Response> {
    const nothing = () => nothingAtAddress(origin, pathname);
    const h = request.headers;
    const params = [...url.searchParams.keys()];
    if ((request.method !== "GET" && request.method !== "HEAD") || h.get("authorization") !== null || h.get("upgrade") !== null || params.length !== 1) return nothing();
    const here = parseResourcePath(pathname, origin);
    if (!here) return nothing();
    const at = await fileAt(this.ctx.exports, here.handle, here.segments);
    if (!at || at.ref.host !== "cloud" || !parseDid(at.hit.app) || at.hit.rest.length === 0 || at.hit.rest[0]!.startsWith("_")) return nothing();
    const { hit, ref } = at;
    // The path in its one spelling: what was signed, and what the app gets.
    const path = canonicalPath(`/${pathname.split("/").slice(2 + hit.at + 1).join("/")}`);
    const sig = url.searchParams.get(SIG_PARAM)!;
    if (!origin || !path) return nothing();
    const signed = await checkSig(await urlKey(this.ctx.exports), sig, { origin, app: hit.app, liveWorker: hit.id, path });
    if (!signed) return nothing();
    const target: InstanceTarget = { kind: "actor", className: ref.name, name: ref.key, path };
    const { exp, grant } = signed;
    const call: Call = { app: hit.app, user: "", target, client: {}, signed: { exp, grant } };
    const headers = forwardedHeaders(request);
    headers.set("x-appos-call", JSON.stringify(call));
    const res: Response = await toRunner(
      () => this.ctx.exports.AppRunner.getByName(instanceName(hit.app, target)),
      () => new Request(url, { method: request.method, headers, redirect: "manual" }),
    );
    // A LiveWorker gone or not running the app any more: the same answer as for nothing.
    if (res.status === 401 || res.status === 404) {
      await res.body?.cancel().catch(() => {});
      return nothing();
    }
    return signedAnswer(res);
  }

  /**
   * An agent's file token at an address. It passes only when every one of these holds; any that
   * doesn't is the same 401 (invalid_token), so a token for one file says nothing about another:
   *   - it is a platform file token (signature, type, an hour at most), issued by this deployment (iss);
   *   - its resource (aud) is on this deployment's origin, and the request is that resource or under it, segment by
   *     segment;
   *   - the address reaches, now, the very file it was issued for (its app and LiveWorker id): a file renamed away,
   *     deleted, or made again at the same path is not it;
   *   - the file's runner still holds its grant, for its person, who still holds a role there (AppRunner #handle).
   * The token goes no further than here: the app gets the platform's stamp, never Authorization.
   */
  async #asAgent(request: Request, url: URL, pathname: string, token: string, origin: string): Promise<Response> {
    const refused = () => nothingAtAddress(origin, pathname, true);
    const { verifying } = await platformKeys(this.ctx.exports);
    let claims;
    try {
      claims = await verifyFileToken(token, verifying);
    } catch (e) {
      if (e instanceof TokenError) return refused();
      throw e;
    }
    const aud = parseResource(claims.aud, origin);
    const here = parseResourcePath(pathname, origin);
    if (!origin || claims.iss !== origin || !aud || !here || aud.handle !== here.handle || !underResource(aud.segments, here.segments)) return refused();
    const at = await fileAt(this.ctx.exports, here.handle, here.segments);
    if (!at || at.ref.host !== "cloud" || at.hit.app !== claims.app || at.hit.id !== claims.lw) return refused();
    const { hit, ref } = at;
    // What is under the file goes to its fetch() as the client wrote it; names starting with "_" are the platform's.
    if (hit.rest[0]?.startsWith("_")) return refused();
    const raw = pathname.split("/").slice(2 + hit.at + 1);
    // A token for the file's MCP server (…/<name>/mcp, in any spelling) reaches that server alone: the path /mcp as the
    // platform routes it, never fetch() under or beside it.
    const sub = aud.segments.slice(hit.at + 1);
    if (sub.length === 1 && sub[0]!.toLowerCase() === "mcp" && !(raw.length === 1 && raw[0] === "mcp")) return refused();
    const target: InstanceTarget = { kind: "actor", className: ref.name, name: ref.key, path: `/${raw.join("/")}` };
    // git's push at the repository itself (…/<name>.git/git-receive-pack): its pack may be far over 1 MB. The runner
    // takes it, streamed, up to the limit the build declares for git (appos.openWeb.maxBody) once it knows the role.
    // Every other request's body is read here, up to 1 MB, and goes on whole.
    const gitPush = request.method === "POST" && parseGitAddress(pathname)?.route === "/git-receive-pack" && hit.rest.length === 1;
    const write = request.method !== "GET" && request.method !== "HEAD";
    let body: BodyInit | null = null;
    if (write && gitPush) {
      body = request.body;
      streamedOn.add(request);
    } else if (write && request.body) {
      const bytes = await readRequestCapped(request, LIMITS.requestBytes);
      if (!bytes) return fail("too-big", "Request bodies are capped at 1 MB.", 413);
      body = bytes as BodyInit;
    }
    // How it came (via) is the grant's to say (AppRunner #handle), not the token's.
    const call: Call = {
      app: hit.app,
      user: claims.sub,
      target,
      client: {},
      agent: { grant: claims.gid, client: claims.client_id, role: claims.role, resource: aud.url, exp: claims.exp, ...(gitPush ? { gitPush: true as const } : {}) },
    };
    // As the shell's: no credentials, nothing the platform sets.
    const headers = forwardedHeaders(request);
    headers.set("x-appos-call", JSON.stringify(call));
    // A body read here goes on with its own length.
    if (body instanceof Uint8Array) for (const k of ["content-length", "transfer-encoding"]) headers.delete(k);
    const res: Response = await toRunner(
      () => this.ctx.exports.AppRunner.getByName(instanceName(hit.app, target)),
      () => new Request(url, { method: request.method, headers, body, redirect: "manual" }),
    );
    if (res.headers.get(AGENT_REFUSED) !== null) {
      await res.body?.cancel().catch(() => {});
      return refused();
    }
    if (res.status === 101 && res.webSocket) return new Response(null, { status: 101, webSocket: res.webSocket, headers: res.headers });
    // The app answers at appOS's own origin: no cookies for it, nothing of the platform's, and nothing a browser runs.
    const out = withoutPlatformHeaders(res);
    return sealAnswer(out, true);
  }

  /**
   * An agent's workspace token at its person's workspace: /<handle>/mcp, the workspace's
   * MCP server (workers/cloud/workspace-mcp.ts), and GET /<handle>/agent, which says where it is. It passes only when every one
   * of these holds; any that doesn't is the same 401 (invalid_token):
   *   - it is a platform workspace token (signature, type, an hour at most), issued by this deployment (iss);
   *   - its resource (aud) is a workspace on this origin, the path is that workspace's /mcp or /agent spelled exactly,
   *     and a token for …/mcp is at /mcp;
   *   - the handle is the token's person's now: no token reaches anyone else's workspace;
   *   - their Workspace still holds the grant, for that client and exactly that resource.
   * Each file is then reached at its own /mcp as that person, through the grant linked on it for this agent: the
   * file's runner checks that grant and the person's role on every request, as for a file token, and caps the role.
   */
  async #asWorkspace(request: Request, pathname: string, token: string, origin: string): Promise<Response> {
    const refused = () => nothingAtAddress(origin, pathname, true);
    const { verifying } = await platformKeys(this.ctx.exports);
    let claims;
    try {
      claims = await verifyWorkspaceToken(token, verifying);
    } catch (e) {
      if (e instanceof TokenError) return refused();
      throw e;
    }
    const aud = parseWorkspaceResource(claims.aud, origin);
    const here = workspacePath(pathname);
    if (!origin || claims.iss !== origin || !aud || !here || aud.handle !== here.handle || !workspaceCovers(aud, here.at)) return refused();
    const owner: string | null = await this.ctx.exports.Directory.getByName("all").userOf(here.handle);
    if (owner !== claims.sub) return refused();
    const workspace = this.ctx.exports.Workspace.getByName(claims.sub);
    const live: { files: Attachment[] } | null = await workspace.check(claims.gid, claims.sub, claims.client_id, aud.url);
    if (!live) return refused();
    if (Number(request.headers.get("content-length")) > LIMITS.requestBytes) return fail("too-big", "Request bodies are capped at 1 MB.", 413);
    let res: Response;
    if (here.at === "agent") {
      res = request.method === "GET" ? json({ surface: "mcp", mcp: `${origin}/${here.handle}/mcp` }) : fail("method", "GET.", 405);
    } else {
      const { workspaceMcp, openFileServer } = await import("./workspace-mcp");
      res = await workspaceMcp(request, this.#workspaceDeps(claims, aud.url, live.files, openFileServer));
    }
    const out = withoutPlatformHeaders(res);
    return sealAnswer(out, true);
  }

  /**
   * What the workspace's MCP server reaches for one request (workers/cloud/workspace-mcp.ts): the files attached to this agent
   * that still let it in, and each one's own MCP server, reached at its runner as the workspace's forward (Call.agent
   * with `workspace`). A file that refuses (its linked grant revoked, its person's role gone, in Trash) comes off.
   */
  #workspaceDeps(claims: { sub: string; client_id: string; gid: string; exp: number }, resource: string, attached: Attachment[], openFileServer: typeof import("./workspace-mcp").openFileServer) {
    const exports = this.ctx.exports;
    const workspace = exports.Workspace.getByName(claims.sub);
    // A file that refused: off the workspace, and the grant linked there ends too (a file in Trash keeps it otherwise).
    const drop = async (a: Attachment) => {
      const gone: Attachment | undefined = await workspace.detach(claims.gid, a.app, a.id).catch(() => undefined);
      if (gone) await unlinkFile(exports, gone, claims.gid);
    };
    const bySlug = new Map(attached.map((a) => [a.slug, a]));
    const runnerOf = (a: Attachment) => {
      const ref = parseLiveWorkerId(a.id);
      return ref && ref.host === "cloud" ? { ref, stub: () => exports.AppRunner.getByName(instanceName(a.app, { className: ref.name, name: ref.key })) } : undefined;
    };
    /** One attached file, asked whether its linked grant still lets the agent in (no LiveWorker wakes for it). */
    const check = async (a: Attachment): Promise<WorkspaceFile | null> => {
      const r = runnerOf(a);
      // null: the file refuses, so it comes off; undefined: it didn't answer, so it is left out this time only.
      const role: Role | null | undefined = r
        ? await r
            .stub()
            .platformAgentLinked({ app: a.app, className: r.ref.name, grant: a.grant, user: claims.sub, client: claims.client_id, resource, workspace: claims.gid })
            .catch((e: unknown) => {
              log("workspace-check-error", { message: e instanceof Error ? e.message : String(e) });
              return undefined;
            })
        : null;
      if (role === null) await drop(a);
      return role ? { file: a.slug, name: a.name, app: a.app, kind: a.kind, role } : null;
    };
    return {
      files: async (): Promise<WorkspaceFile[]> => (await Promise.all(attached.map(check))).filter((f): f is WorkspaceFile => f !== null),
      // A call names one file: only that one is asked.
      file: async (slug: string): Promise<WorkspaceFile | undefined> => {
        const a = bySlug.get(slug);
        return (a && (await check(a))) ?? undefined;
      },
      open: async (f: WorkspaceFile, budget?: ReadBudget) => {
        const a = bySlug.get(f.file);
        const r = a && runnerOf(a);
        if (!a || !r) throw new Unreachable(f.file);
        let refused = false;
        const target: InstanceTarget = { kind: "actor", className: r.ref.name, name: r.ref.key, path: "/mcp" };
        const call: Call = {
          app: a.app,
          user: claims.sub,
          target,
          client: {},
          agent: { grant: a.grant, client: claims.client_id, role: a.role, resource, exp: claims.exp, workspace: claims.gid },
        };
        const toFile = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
          const req = new Request(input, init);
          if (req.signal.aborted) throw req.signal.reason ?? new DOMException("Aborted", "AbortError");
          const body = req.method === "GET" || req.method === "HEAD" ? null : new Uint8Array(await req.arrayBuffer());
          if (body && body.byteLength > LIMITS.requestBytes) return fail("too-big", "Request bodies are capped at 1 MB.", 413);
          // As an agent's own request: no credentials, nothing the platform sets.
          const headers = appHeaders(req.headers);
          headers.set("x-appos-call", JSON.stringify(call));
          // The agent's cancel (its signal, through the MCP client) reaches the file's request too.
          const res: Response = await toRunner(r.stub, () => new Request("https://appos-cloud.internal/v1/workspace/mcp", { method: req.method, headers, body, redirect: "manual", signal: req.signal }));
          if (res.headers.get(AGENT_REFUSED) !== null) {
            refused = true;
            await res.body?.cancel().catch(() => {});
            await drop(a);
          }
          return res;
        };
        const guard = async <T>(p: Promise<T>): Promise<T> => {
          try {
            return await p;
          } catch (e) {
            throw refused ? new Unreachable(f.file) : e;
          }
        };
        const server = await guard(openFileServer(toFile, budget));
        return {
          tools: () => guard(server.tools()),
          call: (tool: string, args: Record<string, unknown> | undefined, signal?: AbortSignal) => guard(server.call(tool, args, signal)),
          close: () => server.close(),
        };
      },
      log,
    };
  }

  /**
   * The app's server Worker: its appos.server module, the build the client runs,
   * one stateless Worker per build, secrets revision, runtime version and user (the loader's key). It gets the app's
   * secrets as env, the verified user as x-appos-user, and the network its
   * manifest lists plus appOS's AI gateway (Gateway, props.user).
   */
  async #server(request: Request, url: URL, claims: { aud: string; lbl: string; sub: string }, hash: string, path: string): Promise<Response> {
    const started = Date.now();
    const store = this.ctx.exports.AppStore.getByName(claims.aud);
    const stored: { record: Deployed; code: string } | { retired: number } | null = HASH.test(hash) ? await store.serverCode(hash) : null;
    if (stored && "retired" in stored) return fail("build-retired", `The publisher retired this build's server: update the app to build ${stored.retired} or later.`, 409);
    if (!stored) {
      const known = HASH.test(hash) && (await store.get(hash));
      return known ? fail("no-server", "This app declares no appos.server.", 404) : fail("bundle-unknown", "Upload this bundle to the cloud first.", 409, { hash });
    }
    const { record, code } = stored;
    if ((await sha256Hex(new TextEncoder().encode(code))) !== record.server!.codeHash) {
      return fail("backend-error", "The stored server does not match its verified hash.", 500);
    }
    const secrets: { rev: number; values: Record<string, string> } = await store.secrets();
    // One Worker per user too: its AI gateway serves that user's calls with their key.
    const userTag = (await sha256Hex(new TextEncoder().encode(claims.sub))).slice(0, 32);
    // The config but the code (its bundle's hash) and the bindings (the secrets' rev, the user) is in the id.
    const config = { compatibilityDate: COMPATIBILITY_DATE, mainModule: "server.js", limits: { cpuMs: LIMITS.cpuMs, subRequests: LIMITS.subRequests } };
    const worker = this.env.LOADER.get(`appos-server:${configVersion(config)}:${hash}:${secrets.rev}:${userTag}`, async () => ({
      ...config,
      modules: { "server.js": { js: code } },
      env: { AI_GATEWAY_API_KEY: APPOS_GATEWAY_KEY, ...secrets.values },
      globalOutbound: this.ctx.exports.Gateway({
        props: { allow: record.network, app: record.did, user: claims.sub },
      }),
      tails: [this.ctx.exports.Tail({ props: { app: record.did } })],
    }));
    const headers = forwardedHeaders(request);
    headers.set("x-appos-user", claims.sub);
    const target = new URL(path + url.search, `https://${claims.lbl}.apps.auiusercontent.com`);
    const write = !["GET", "HEAD"].includes(request.method);
    let res: Response;
    try {
      res = await worker.getEntrypoint().fetch(new Request(target, { method: request.method, headers, body: write ? request.body : undefined, redirect: "manual" }));
    } catch (e) {
      log("server-error", { app: claims.aud, message: e instanceof Error ? e.stack : String(e) });
      res = fail("backend-error", e instanceof Error ? e.message : String(e), 500);
    }
    log("request", { app: claims.aud, kind: "server", status: res.status, ms: Date.now() - started });
    const out = withoutPlatformHeaders(res);
    // A model call this request made was refused: the shell asks, or offers Settings or a higher limit.
    // A streamed body makes its calls later: the shell asks GET /ai/refused?since= once it ends.
    const refused: string | null = await this.ctx.exports.AiAccount.getByName(claims.sub).refusedSince(claims.aud, started);
    if (refused) out.headers.set(AI_REFUSED_HEADER, refused);
    out.headers.set(AI_SINCE_HEADER, String(started));
    return sealAnswer(out);
  }
}


/**
 * A request's headers as app code may see them: no cookie, nothing the platform sets (x-appos-*), and no
 * Authorization unless `authorization` (the open web's own: a caller's credential for the app, not appOS's).
 */
export function appHeaders(from: Headers, keep: { authorization?: boolean } = {}): Headers {
  const headers = new Headers();
  for (const [k, v] of from) {
    const name = k.toLowerCase();
    if (name === "cookie" || name.startsWith("x-appos-") || (name === "authorization" && !keep.authorization)) continue;
    headers.set(k, v);
  }
  return headers;
}


/**
 * An app's answer without the platform's headers (x-appos-*). Its cookies go in AppEntry's withoutCookies (cookies.ts),
 * on every answer there.
 */
export function withoutPlatformHeaders(res: Response): Response {
  const out = new Response(res.body, res);
  for (const k of [...out.headers.keys()]) if (k.toLowerCase().startsWith("x-appos-")) out.headers.delete(k);
  return out;
}

/** Headers from the frame that reach app code: appHeaders, without the bearer subprotocol. */
function forwardedHeaders(request: Request): Headers {
  const headers = appHeaders(request.headers);
  const protocol = headers.get("sec-websocket-protocol");
  if (protocol !== null) {
    const kept = protocol.split(",").map((s) => s.trim()).filter((p) => !p.startsWith(BEARER_PROTOCOL));
    if (kept.length) headers.set("sec-websocket-protocol", kept.join(", "));
    else headers.delete("sec-websocket-protocol");
  }
  return headers;
}

// --- ShellEntry: the dashboard (through the dashboard worker)

let verifyShared: ReturnType<typeof sharedVerify> | undefined;
/** Each person's membership as this isolate last kept it in the Directory (#person): it is written only when it changes. */
const membershipSeen = new Map<string, string>();

// The person's connections. Bound under the name it began with: renaming a Durable Object class is a migration of
// every person's account (wrangler's renamed_classes), which is Simon's to run.
export { ConnectionsAccount as GithubAccount };
export { AppRunner } from "./app-runner";
export { LiveFile, FileQuota, AiAccount, HookRelay, SignInRenewals, OAuthClients, MintStore };


/** The shell's own query parameters on an app's WebSocket dial (src/lib/backend.ts), as the x-appos-client-* headers. */
const CLIENT_PARAMS = new Set(["appos_v", "appos_b", "appos_h"]);

/**
 * `search` without the parameters `names` holds (by name as URLSearchParams reads it), the rest byte for byte and in
 * order: an app that reads its raw query or checks a signature over it gets what its page sent.
 */
export function withoutParams(search: string, names: Set<string>): string {
  if (!search || search === "?") return search;
  const kept = search
    .slice(1)
    .split("&")
    .filter((pair) => {
      const raw = pair.split("=", 1)[0]!.replace(/\+/g, " ");
      let name: string;
      try {
        name = decodeURIComponent(raw);
      } catch {
        name = raw;
      }
      return !names.has(name);
    });
  return kept.length ? `?${kept.join("&")}` : "";
}



export class ShellEntry extends WorkerEntrypoint<Env> {
  /** The dashboard's record of sign-in renewals (workers/dashboard/renewal.ts, workers/cloud/renewals.ts). */
  renewalGet(id: string): Promise<string | null> {
    return this.ctx.exports.SignInRenewals.getByName("host").get(id);
  }

  renewalPut(id: string, value: string): Promise<void> {
    return this.ctx.exports.SignInRenewals.getByName("host").put(id, value);
  }

  /** An app's builds uploaded to the App Store, newest first: the dashboard lists them in the app's feed. */
  storeFeed(did: string): Promise<Upload[]> {
    return this.ctx.exports.AppStore.getByName(did).published();
  }

  storeHeads(dids: string[]): Promise<Record<string, Upload>> {
    return this.ctx.exports.AppStore.getByName(STORE_CATALOG).catalogHeads(dids);
  }

  /** The person a verified accounts token names, with the name and avatar it carries. */
  async #person(request: Request): Promise<({ sub: string; handle?: string } & Profile) | undefined> {
    const auth = request.headers.get("authorization");
    if (!auth?.startsWith("Bearer ")) return undefined;
    // This host's auth adapter (workers/cloud/auth.ts): assistant-ui accounts.
    // Shared between requests, safely (workers/cloud/auth.ts, sharedVerify): this request is kept alive until its verify is done.
    verifyShared ??= sharedVerify(() => accountsAuth({ issuer: this.env.AUI_ISSUER, audience: this.env.AUI_AUDIENCE.split(/\s+/).filter(Boolean) }), (error) => log("verify-retry", { error }));
    const p = await verifyShared(auth.slice(7), (promise) => this.ctx.waitUntil(promise));
    // Kept for agents' refreshes (oauth-routes.ts memberNow), from every verified sign-in, a refused one too (first, so
    // a sign-in that no longer passes replaces a record that did); written when it changed, once per person per isolate.
    const membership = p && membershipOf(p);
    if (p && membership) {
      const seen = JSON.stringify(membership);
      if (membershipSeen.get(p.id) !== seen) {
        await this.ctx.exports.Directory.getByName("all").noteMembership(p.id, membership);
        membershipSeen.set(p.id, seen);
      }
    }
    // A CLI's device login (no web session) reaches /cli/* only, where what it gets is marked as a CLI's: put in the
    // shell's cookie, it would be a whole browser session.
    if (p && !p.web && !/^\/api\/cloud\/cli(\/|$)/.test(new URL(request.url).pathname)) return undefined;
    // Members only (workers/dashboard/members-only.ts): the dashboard names the extra members on a CLI's requests, whose
    // sign-in only the cloud verifies. Only the dashboard's binding reaches this entrypoint, with headers it wrote.
    const members = request.headers.get(MEMBERS_ONLY);
    if (p && members !== null && !p.member?.(members)) throw new NotAMember();
    return p ? { sub: p.id, name: p.name, image: p.image, handle: p.handle } : undefined;
  }

  async #mint(request: Request, path: string, user: string): Promise<Response> {
    if (request.method !== "POST") return fail("method", "POST it.", 405);
    try {
      if (path === "/cli/mint/call") {
        const body = (await jsonBody(request)) as { op?: unknown; input?: unknown } | null;
        if (!body || typeof body.op !== "string") return fail("bad-request", "Send { op, input }.", 400);
        return json(await mintCall(this.ctx.exports, user, body.op, body.input));
      }
      const q = new URL(request.url).searchParams;
      const bytes = await readRequestCapped(request, MAX_DEPLOY_BYTES);
      if (!bytes) return fail("too-big", `A build is capped at ${MAX_DEPLOY_BYTES >> 20} MB.`, 413);
      if (!bytes.length) return fail("bad-request", "Send the app's .wbn (or .swbn) as the body.", 400);
      return json(await mintDeploy(this.ctx.exports, user, { app: q.get("app") ?? "", bytes, note: q.get("note") ?? undefined, store: q.get("store") ?? undefined }));
    } catch (e) {
      if (e instanceof MintError) return fail(e.code, e.message, e.status);
      throw e;
    }
  }

  async #user(request: Request): Promise<string | undefined> {
    return (await this.#person(request))?.sub;
  }

  /**
   * Errors in the signed-in person's shell and its apps' pages (workers/dashboard/src/lib/error-reports.ts): { app, reports }, `app` a
   * DID, an app from a URL's urlAppReportId or "appos-shell", each report one client-error line in Workers Logs. Who
   * sent it isn't logged.
   */
  async #errorReports(request: Request): Promise<Response> {
    const raw = await readRequestCapped(request, MAX_REPORTS_BYTES);
    if (!raw) return fail("too-big", `Error reports are capped at ${MAX_REPORTS_BYTES / 1024} KB a request.`, 413);
    let body: { app?: unknown } | null;
    try {
      body = JSON.parse(new TextDecoder().decode(raw)) as { app?: unknown } | null;
    } catch {
      return fail("bad-request", "Send JSON.", 400);
    }
    const app = body?.app;
    if (!isReportApp(app)) return fail("bad-app", `Name the app: its DID, an app from a URL's "<origin>#<label>", or "${SHELL_APP}".`, 400);
    const reports = readErrorReports(body);
    if (!reports) return fail("bad-request", `Send { app, reports }, at most ${MAX_REPORTS} reports.`, 400);
    const version = reportVersion((body as { version?: unknown }).version);
    for (const r of reports) log("client-error", { app, ...(version && { version }), code: r.code, message: r.message, route: r.route, count: r.count });
    return json({ kept: reports.length }, 202);
  }

  /**
   * Slow spots in the signed-in person's shell and its apps' pages (workers/dashboard/src/lib/perf-reports.ts): { app,
   * version?, reports }, each report one client-perf line in Workers Logs (times, element shapes, script URLs, the
   * path), which nomOS reads as perf groups. `app` is the shell's word for the frame it ran. Who sent it isn't logged.
   */
  async #perfReports(request: Request): Promise<Response> {
    const raw = await readRequestCapped(request, MAX_PERF_BYTES);
    if (!raw) return fail("too-big", `Perf reports are capped at ${MAX_PERF_BYTES / 1024} KB a request.`, 413);
    let body: { app?: unknown; version?: unknown } | null;
    try {
      body = JSON.parse(new TextDecoder().decode(raw)) as { app?: unknown; version?: unknown } | null;
    } catch {
      return fail("bad-request", "Send JSON.", 400);
    }
    const app = body?.app;
    if (!isReportApp(app)) return fail("bad-app", `Name the app: its DID, an app from a URL's "<origin>#<label>", or "${SHELL_APP}".`, 400);
    const reports = readPerfReports(body);
    if (!reports) return fail("bad-request", `Send { app, version?, reports }, at most ${MAX_PERF} reports.`, 400);
    const version = reportVersion(body?.version);
    for (const report of reports) log("client-perf", { app, ...(version && { version }), report });
    return json({ kept: reports.length }, 202);
  }

  /**
   * A file's address, /<owner's handle>/<folders>/<name>[.<extension>]: the file
   * it names, for someone who may open it. Anyone else gets the same 404 as for a path that names nothing.
   */
  async #resolvePath(p: string, user: string): Promise<Response> {
    const none = () => fail("not-found", "Nothing at that address, or it isn't shared with you.", 404);
    let segments: string[];
    try {
      segments = p.split("/").filter(Boolean).map((s) => decodeURIComponent(s));
    } catch {
      return none();
    }
    if (segments.length < 2 || segments.length > 66) return none();
    let handle: string;
    try {
      handle = cleanHandle(segments[0]);
    } catch {
      return none();
    }
    const owner: string | null = await this.ctx.exports.Directory.getByName("all").userOf(handle);
    if (!owner) return none();
    const hit: { app: string; id: string } | null = await this.ctx.exports.Drive.getByName(owner).resolve(segments.slice(1));
    const ref = hit && parseLiveWorkerId(hit.id);
    if (!hit || !ref) return none();
    const store = this.ctx.exports.AppStore.getByName(hit.app);
    const [role, latest]: [Role | null, Deployed | null] = await Promise.all([store.roleOf(ref.name, ref.key, user), store.latest()]);
    if (!role) return none();
    return json({ app: hit.app, id: hit.id, role, ...(latest ? { hash: latest.bundleHash } : {}) });
  }

  /**
   * The person's file tree (workers/cloud/drive.ts). GET /drive: their folders and files' names. POST /drive { op, … }:
   * rename, move, mkdir, folder (rename or move one), rmdir.
   */
  async #drive(request: Request, path: string, user: string): Promise<Response> {
    const drive = this.ctx.exports.Drive.getByName(user);
    if (path === "/drive" && request.method === "GET") return json(await drive.list());
    const body = request.method === "POST" ? ((await jsonBody(request)) as Record<string, unknown> | null) : null;
    if (path === "/drive" && request.method === "POST") {
      const op = driveOp(body);
      if (!op) return fail("bad-request", "Send { op: rename | move | mkdir | folder | rmdir, … }.", 400);
      const r: ReturnType<Drive["change"]> = await drive.change(op);
      return r.error ? fail(r.error.code, r.error.message, r.error.status) : json(r);
    }
    return fail("not-found", "Not found", 404);
  }

  /**
   * The person's workspace (workers/cloud/workspace.ts), as they manage it:
   *   GET    /workspace                          { address, mcp, agents: [{ id, client, name, kind, via, resource, at, used?, files }] }
   *   DELETE /workspace/files { agent, app, id }  takes it off, and that grant ends
   *   DELETE /workspace/agents { id }            ends an agent: its tokens, and every grant it linked
   */
  async #workspace(request: Request, path: string, user: string): Promise<Response> {
    const exports = this.ctx.exports;
    const ws = exports.Workspace.getByName(user);
    if (path === "/workspace" && request.method === "GET") {
      const handle: string | null = await exports.Directory.getByName("all").handleOf(user);
      const origin = shellOrigins(this.env)[0] ?? "";
      return json({ ...(handle ? { address: `${origin}/${handle}`, mcp: `${origin}/${handle}/mcp` } : {}), agents: await ws.agents() });
    }
    const body = (await jsonBody(request)) as Record<string, unknown> | null;
    const str = (k: string) => (typeof body?.[k] === "string" ? (body[k] as string) : "");
    if (path === "/workspace/agents" && request.method === "DELETE") {
      return (await ws.revoke(str("id"))) ? json({ revoked: str("id") }) : fail("no-agent", "No such agent in your workspace.", 404);
    }
    if (path !== "/workspace/files" || request.method !== "DELETE") return fail("not-found", "Not found", 404);
    const agent: { id: string; client: string; name: string; kind: ClientKind; resource: string } | undefined = await ws.agent(str("agent"));
    if (!agent) return fail("no-agent", "No such agent in your workspace.", 404);
    const app = str("app");
    const ref = parseLiveWorkerId(str("id"));
    if (!parseDid(app) || !ref || ref.host !== "cloud") return fail("bad-request", "Send { agent, app, id }: the agent's id and a cloud file's app DID and id.", 400);
    const gone: Attachment | undefined = await ws.detach(agent.id, app, str("id"));
    if (!gone) return fail("not-attached", "That file isn't attached to this agent.", 404);
    await unlinkFile(exports, gone, agent.id);
    return json({ detached: gone });
  }

  async fetch(request: Request): Promise<Response> {
    return leaving(request, () => this.#answer(request));
  }

  async #answer(request: Request): Promise<Response> {
    try {
      return await this.#route(request);
    } catch (e) {
      // Never a bare 500 to the shell: JSON it can read, and retry.
      if (e instanceof NotAMember) return fail("not-a-member", "appOS is private for now, and this account has no access.", 403);
      if (e instanceof SignInUnavailable) {
        log("sign-in-unavailable", { error: e.message.slice(0, 200) });
        return fail("sign-in-unavailable", "appOS couldn't check your sign-in just now. Try again.", 503);
      }
      log("shell-error", { path: new URL(request.url).pathname, error: e instanceof Error ? e.message.slice(0, 300) : String(e) });
      return fail("cloud-error", "The appOS cloud hit an error. Try again.", 500);
    }
  }

  async #route(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname.replace(/^\/api\/cloud/, "");
    const latest =/^\/bundles\/([^/]+)\/latest$/.exec(path);
    if (latest && request.method === "GET") {
      // The newest build anyone ran with this cloud. Public, but the dashboard keeps the hash of a store-only app's for
      // members (workers/dashboard/worker.ts storeOnlyLatest): the hash is what opens a build.
      const did = didIn(latest[1]);
      if (!did) return fail("bad-did", "Not a supported DID.", 400);
      const r: Deployed | null = await this.ctx.exports.AppStore.getByName(did).latest();
      return r
        ? json({ version: r.version, build: r.build, hash: r.bundleHash, did: r.did })
        : fail("not-found", "The cloud has no build of this app.", 404);
    }
    // Mint's public files (workers/cloud/mint.ts): its apps' DID documents and feeds, and each store's catalog. Public like
    // bundles by hash: the sandbox resolves the DIDs, appOS reads the feeds; a store's catalog is
    // there for whoever is given its link (Mint's page and CLI print it), and nothing in appOS reads it.
    const mintFile = request.method === "GET" || request.method === "HEAD" ? parseMintPath(path) : undefined;
    if (mintFile) {
      const doc = await mintPublic(this.ctx.exports, mintFile.store, mintFile.app, mintFile.file);
      if (!doc) return fail("not-found", "Mint has nothing here.", 404);
      const type = mintFile.file === "did.json" ? "application/did+json" : "application/json";
      return new Response(JSON.stringify(doc), { headers: { "Content-Type": type, "Cache-Control": "no-cache", "Access-Control-Allow-Origin": "*", "X-Content-Type-Options": "nosniff" } });
    }
    // A bundle over 32 MB, in parts (AppStore.beginParts, putParts): POST its first bytes with ?size, PUT each part
    // (?hash&upload&part, straight into the R2 upload, which only its id opens), POST the parts' etags (?hash&upload).
    // /bundles/<DID>/parts from a signed-in person, /store/<DID>/parts into the App Store, on the signature alone.
    const parts = /^\/(bundles|store)\/([^/]+)\/parts$/.exec(path);
    if (parts && (request.method === "POST" || request.method === "PUT")) {
      const did = didIn(parts[2]);
      if (!did) return fail("bad-did", "Not a supported DID.", 400);
      const by = parts[1] === "bundles" ? await this.#user(request) : "";
      if (by === undefined) return fail("signed-out", "Sign in to upload app backends.", 401);
      const q = url.searchParams;
      if (request.method === "PUT") {
        const [hash, upload, n] = [q.get("hash") ?? "", q.get("upload") ?? "", Number(q.get("part"))];
        if (!HASH.test(hash) || !upload || !Number.isInteger(n) || n < 1 || n > MAX_PARTS_BUNDLE_BYTES / BUNDLE_PART_BYTES) {
          return fail("bad-request", "Name the upload and the part: ?hash=&upload=&part=.", 400);
        }
        if (!(await this.ctx.exports.AppStore.getByName(did).partOpen(hash, upload, n))) return fail("no-upload", "That upload isn't open: start it again.", 404);
        const bytes = await readRequestCapped(request, BUNDLE_PART_BYTES);
        if (!bytes) return fail("too-big", `A part is at most ${BUNDLE_PART_BYTES >> 20} MB.`, 413);
        try {
          const { etag } = await this.env.BLOBS.resumeMultipartUpload(bundleKey(did, hash), upload).uploadPart(n, bytes);
          return json({ etag });
        } catch (e) {
          return fail("no-upload", `That upload isn't open: ${e instanceof Error ? e.message : String(e)}`, 404);
        }
      }
      const to = new URL("https://store/parts");
      for (const name of ["size", "hash", "upload", "at", "sig"]) if (q.has(name)) to.searchParams.set(name, q.get(name)!);
      to.searchParams.set("did", did);
      if (by) to.searchParams.set("by", by);
      else to.searchParams.set("publish", "");
      return this.ctx.exports.AppStore.getByName(did).fetch(new Request(to, { method: "POST", body: request.body, headers: { "content-length": request.headers.get("content-length") ?? "" } }));
    }
    const m =/^\/bundles\/([^/]+)(?:\/([0-9a-f]{128}))?(\/info)?$/.exec(path);
    if (m) {
      const did = didIn(m[1]);
      if (!did) return fail("bad-did", "Not a supported DID.", 400);
      const store = this.ctx.exports.AppStore.getByName(did);
      // Read-only and public, for every app, members-only store apps' too: the hash is the capability. Anyone with a
      // share link, or a feed that lists the build, fetches it.
      if (request.method === "GET" && m[2] && m[3]) {
        const r: Deployed | null = await store.get(m[2]);
        return r
          ? json({ version: r.version, build: r.build, hash: r.bundleHash, did: r.did })
          : fail("not-found", "Unknown bundle.", 404);
      }
      // GET and HEAD of a bundle by hash: the dashboard worker redirects them to BUNDLES itself (toBundle).
      if (request.method === "POST" && !m[2]) {
        if (!(await this.#user(request))) return fail("signed-out", "Sign in to upload app backends.", 401);
        return store.fetch(
          new Request(`https://store/put?did=${encodeURIComponent(did)}`, {
            method: "POST",
            body: request.body,
            headers: { "content-length": request.headers.get("content-length") ?? "" },
          }),
        );
      }
      return fail("method", "Not allowed.", 405);
    }
    // An App Store upload, from the dashboard: the publisher's signature over this upload is the credential.
    const upload = /^\/store\/([^/]+)$/.exec(path);
    if (upload && request.method === "POST") {
      const did = didIn(upload[1]);
      if (!did) return fail("bad-did", "Not a supported DID.", 400);
      const to = new URL("https://store/put?publish");
      for (const name of ["at", "sig"]) if (url.searchParams.has(name)) to.searchParams.set(name, url.searchParams.get(name)!);
      to.searchParams.set("did", did);
      return this.ctx.exports.AppStore.getByName(did).fetch(
        new Request(to, {
          method: "POST",
          body: request.body,
          headers: { "content-length": request.headers.get("content-length") ?? "" },
        }),
      );
    }
    // An app out of the App Store (AppStore.remove): its publisher's signature is the credential.
    if (upload && request.method === "DELETE") {
      const did = didIn(upload[1]);
      if (!did) return fail("bad-did", "Not a supported DID.", 400);
      const q = url.searchParams;
      let signature: Uint8Array;
      try {
        signature = fromBase64(q.get("sig") ?? "");
      } catch {
        return fail("no-proof", "Send ?at=&sig=.", 403);
      }
      const r = await this.ctx.exports.AppStore.getByName(did).remove(did, Number(q.get("at")), signature);
      return "error" in r ? fail(r.error, r.message, r.status) : json(r);
    }
    // An app server's secrets: the publisher's signature is the credential (workers/cloud/secrets.ts).
    const sec = /^\/secrets\/([^/]+)$/.exec(path);
    if (sec && request.method === "POST") {
      const did = didIn(sec[1]);
      if (!did) return fail("bad-did", "Not a supported DID.", 400);
      const raw = await readRequestCapped(request, MAX_UPLOAD_BYTES);
      if (!raw) return fail("too-big", SECRETS_TOO_BIG, 413);
      try {
        const { secrets, iat } = await verifySecrets(JSON.parse(new TextDecoder().decode(raw)), did, { fetcher: didFetcher(this.env, this.ctx.exports) });
        const rev: number | null = await this.ctx.exports.AppStore.getByName(did).setSecrets(secrets, iat);
        if (rev === null) throw new SecretsError("A newer upload of these secrets exists.", 409);
        log("secrets-set", { app: did, rev, count: Object.keys(secrets).length });
        return json({ rev, names: Object.keys(secrets) });
      } catch (e) {
        if (e instanceof SyntaxError) return fail("bad-secrets", "Send JSON.", 400);
        const err = e as { message?: string; status?: number };
        return fail("bad-secrets", err.message ?? String(e), typeof err.status === "number" ? err.status : 400);
      }
    }
    // The webhook relay for hosts only their owner reaches (workers/cloud/relay.ts): a sender's delivery needs no
    // sign-in (the URL's key); the host's own calls carry its owner's accounts token, like a CLI's.
    if (path.startsWith("/hook/relay/") || path === "/cli/relay" || path.startsWith("/cli/relay/")) {
      const owner = path.startsWith("/cli/") ? await this.#user(request) : undefined;
      const relayed = await relayRoute(request, path, owner, shellOrigins(this.env)[0] ?? "", this.ctx.exports);
      if (relayed) return relayed;
    }
    // A webhook delivery to a LiveWorker (env.appos.webhookUrl()): no sign-in; the path's key names the LiveWorker.
    const hook = /^\/hook\/([^/]+)\/([^/]+)\/([A-Za-z0-9_-]{16,64})$/.exec(path);
    if (hook) {
      if (request.method !== "POST") return fail("method", "POST.", 405);
      let did: string;
      try {
        did = decodeURIComponent(hook[1]);
      } catch {
        return fail("not-found", "No such webhook.", 404);
      }
      const target = parseTarget(`${API_PREFIX}actor/${hook[2]}`);
      if (!parseDid(did) || !target || target.kind !== "actor") return fail("not-found", "No such webhook.", 404);
      const headers = new Headers(request.headers);
      headers.delete("x-appos-call");
      headers.set("x-appos-hook", hook[3]);
      return toRunner(
        () => this.ctx.exports.AppRunner.getByName(instanceName(did, target)),
        () => new Request("https://runner.invalid/_hook", { method: "POST", headers, body: request.body }),
      );
    }
    // appOS as the OAuth server for agents (workers/cloud/oauth-routes.ts): the public endpoints need no
    // sign-in; the consent page's calls check it themselves.
    const oauth = await oauthRoute(request, path, {
      origin: shellOrigins(this.env)[0] ?? "",
      exports: this.ctx.exports,
      keys: () => platformKeys(this.ctx.exports),
      accounts: accountsMembership(this.env, log),
      fetchDoc: (u, max) => getPublicWith(this.env, u, max, 5000, false),
      ownHost: (h) => {
        const hostOf = (o: string | undefined) => {
          try {
            return o ? new URL(o).hostname : "";
          } catch {
            return "";
          }
        };
        return isPlatformHost(h) || shellOrigins(this.env).some((o) => hostOf(o) === h) || storeOrigins(this.env).some((o) => hostOf(o) === h);
      },
      person: async () => {
        const p = await this.#person(request);
        if (!p) return undefined;
        const handle: string | null = await this.ctx.exports.Directory.getByName("all").handleOf(p.sub);
        return { sub: p.sub, ...(p.name ? { name: p.name } : {}), ...(handle ? { handle } : {}) };
      },
      log,
    });
    if (oauth) return oauth;
    // Live files have no owner: the link's key is the credential, so no sign-in.
    const file = await liveFileRoute(request, path, this.ctx.exports);
    if (file) return file;
    const person = await this.#person(request);
    const user = person?.sub;
    if (path === "/me" && request.method === "GET") {
      // Their handle (workers/cloud/handles.ts), claimed from their email's local part the first time.
      return json({ user: user ?? null, ...(user ? { handle: await this.ctx.exports.Directory.getByName("all").claim(user, person!.handle) } : {}) });
    }
    if (!user) return fail("signed-out", "Sign in with assistant-ui.", 401);
    if (path === "/error-reports" && request.method === "POST") return this.#errorReports(request);
    if (path === "/perf-reports" && request.method === "POST") return this.#perfReports(request);
    if (path === "/me/handle" && request.method === "PUT") {
      const body = (await jsonBody(request)) as { handle?: unknown } | null;
      const r: { handle?: string; error?: { code: string; message: string; status: number } } = await this.ctx.exports.Directory.getByName("all").set(user, body?.handle);
      return r.error ? fail(r.error.code, r.error.message, r.error.status) : json({ handle: r.handle });
    }
    const who = /^\/people\/([^/]+)$/.exec(path);
    if (who && request.method === "GET") {
      // Invite by handle: the person it names, with what appOS shows of them. Never an email.
      let handle: string;
      try {
        handle = cleanHandle(decodeURIComponent(who[1]));
      } catch {
        return fail("no-person", "No one has that handle.", 404);
      }
      const id: string | null = await this.ctx.exports.Directory.getByName("all").userOf(handle);
      if (!id) return fail("no-person", `No one has the handle @${handle}.`, 404);
      const profile: Profile | null = await this.ctx.exports.Inbox.getByName(id).profile().catch(() => null);
      return json({ id, handle, ...(profile?.name ? { name: profile.name } : {}), ...(profile?.image ? { image: profile.image } : {}) });
    }
    // Mint (workers/cloud/mint.ts), from its CLI on the person's device login: /cli/mint/call { op, input }, and
    // /cli/mint/deploy?app=&note=&store= with the bundle as the body.
    if (path === "/cli/mint/call" || path === "/cli/mint/deploy") return this.#mint(request, path, user);
    // A file's address: the page's, or a CLI's on its device login (the Board CLI's board attach).
    if ((path === "/path" || path === "/cli/path") && request.method === "GET") return this.#resolvePath(new URL(request.url).searchParams.get("p") ?? "", user);
    // The person's file tree (workers/cloud/drive.ts): the page's, or a CLI's on their device login.
    const drive = path === "/drive" || path.startsWith("/drive/") ? path : path === "/cli/drive" || path.startsWith("/cli/drive/") ? path.slice(4) : undefined;
    if (drive) return this.#drive(request, drive, user);
    // The person's workspace: their page's, or a CLI's on their device login.
    const workspace = path === "/workspace" || path.startsWith("/workspace/") ? path : path === "/cli/workspace" || path.startsWith("/cli/workspace/") ? path.slice(4) : undefined;
    if (workspace) return this.#workspace(request, workspace, user);
    // /token: the shell's, per app. /cli/token: the same for a CLI signed in by
    // device login (the dashboard worker sends it here only without an Origin);
    // its token says via: "cli", which AppEntry refuses from any browser.
    if ((path === "/token" || path === "/cli/token") && request.method === "POST") {
      const body = (await jsonBody(request)) as { app?: unknown; url?: unknown } | null;
      const cli = path === "/cli/token";
      // A CLI may name the app by a LiveWorker's CLI URL (…/api/cloud/cli/app/<DID>/actor/<id>), which carries the DID.
      const app = typeof body?.app === "string" ? body.app : cli && typeof body?.url === "string" ? (cliUrlApp(body.url) ?? "") : "";
      if (!parseDid(app)) return fail("bad-did", cli ? "Name the app by its DID ({ app }) or a live file's CLI URL ({ url })." : "Name the app by its DID.", 400);
      const { signing } = await platformKeys(this.ctx.exports);
      const { token, claims } = await mintAppToken(signing, {
        sub: user,
        aud: app,
        lbl: await labelForId(app),
        name: person!.name,
        img: person!.image,
        ...(cli ? { via: "cli" as const } : {}),
      });
      // What appOS last saw of this person, for LiveWorkers they are a member of but never opened.
      if (person!.name || person!.image) {
        await this.ctx.exports.Inbox.getByName(user).setProfile({ name: person!.name, image: person!.image }).catch(() => {});
      }
      if (cli) log("cli-token", { app });
      return json({ token, user, app, exp: claims.exp, expiresAt: claims.exp * 1000, lifetime: TOKEN_LIFETIME_S });
    }
    if (path === "/actors" && request.method === "GET") {
      // The user's LiveWorkers of every app, each with its app (its newest build here, for a device without it),
      // its name and folder (their Drive; a shared one's name is its owner's), and their folders.
      const per = await Promise.all(
        ((await this.ctx.exports.Inbox.getByName(user).apps()) as string[]).map(async (did) => {
          const store = this.ctx.exports.AppStore.getByName(did);
          const [liveWorkers, latest]: [ReturnType<AppStore["liveWorkersOf"]>, Deployed | null] = await Promise.all([store.liveWorkersOf(user), store.latest()]);
          if (!latest) return [];
          const src = bundleUrl(did, latest.bundleHash);
          return liveWorkers.map(({ owner, ...a }) => ({ ...a, owner: owner ?? user, app: { did, src } }));
        }),
      );
      const files = per.flat();
      const directory = this.ctx.exports.Directory.getByName("all");
      // Their handle starts their files' paths (claimed here the first time, as on /me).
      const [mine, handle]: [ReturnType<Drive["list"]>, string] = await Promise.all([this.ctx.exports.Drive.getByName(user).list(), directory.claim(user, person!.handle)]);
      const folderOf = new Map(mine.folders.map((f) => [f.id, f]));
      const pathIn = (d: DriveFile) => {
        const out = [d.name];
        for (let at = d.folder, n = 0; at !== ROOT && n < 64; n++) {
          const f = folderOf.get(at);
          if (!f) break;
          out.unshift(f.name);
          at = f.parent;
        }
        return out;
      };
      const named = new Map<string, { name: string; folder?: string; path?: string }>();
      const pathOf = (h: string | null, segments: string[] | undefined) => (h && segments ? addressPath(h, segments) : undefined);
      for (const d of mine.files) if (d.trashed === undefined) named.set(`${d.app} ${d.id}`, { name: d.name, folder: d.folder, path: pathOf(handle, pathIn(d)) });
      const others = [...new Set(files.map((f) => f.owner).filter((o) => o !== user))];
      await Promise.all(
        others.map(async (o) => {
          const theirs = files.filter((f) => f.owner === o);
          const [got, theirHandle]: [((DriveFile & { path?: string[] }) | null)[], string | null] = await Promise.all([
            this.ctx.exports.Drive.getByName(o)
              .names(theirs.map((f) => ({ app: f.app.did, id: f.id })))
              .catch(() => theirs.map(() => null)),
            directory.handleOf(o),
          ]);
          // Theirs: its name and its address; which of their folders it is in stays theirs.
          got.forEach((d) => d && named.set(`${d.app} ${d.id}`, { name: d.name, path: pathOf(theirHandle, d.path) }));
        }),
      );
      return json({
        handle,
        folders: mine.folders,
        files: files.map(({ owner, ...f }) => {
          const d = named.get(`${f.app.did} ${f.id}`);
          return {
            ...f,
            ...(d ? { title: d.name, ...(owner === user && d.folder && d.folder !== ROOT ? { folder: d.folder } : {}), ...(d.path ? { path: d.path } : {}) } : {}),
          };
        }),
      });
    }
    // A change made under one account (the shell's grant outbox names it, ?as=) never lands in another's.
    const as = new URL(request.url).searchParams.get("as");
    if (as !== null && as !== user) return fail("other-user", "Someone else is signed in here now. This change waits for its own account.", 409);
    if (path === "/ai" || path.startsWith("/ai/")) return aiRoute(request, path, user, this.env, this.ctx.exports, (p) => this.ctx.waitUntil(p));
    if (path === "/connections" || path.startsWith("/connections/")) return connectionsRoute(request, path, user, this.env, this.ctx.exports);
    if (path === "/notifications" && request.method === "GET") {
      return json({ notifications: await this.ctx.exports.Inbox.getByName(user).list() });
    }
    // Shares waiting on this person (AppRunner #sendInvite): GET lists them, POST { app, id, accept } answers one.
    if (path === "/invites" && request.method === "GET") {
      return json({ invites: await this.ctx.exports.Inbox.getByName(user).invites() });
    }
    if (path === "/invites" && request.method === "POST") {
      const body = (await jsonBody(request)) as { app?: unknown; id?: unknown; accept?: unknown } | null;
      const app = typeof body?.app === "string" ? body.app : "";
      const ref = typeof body?.id === "string" ? parseLiveWorkerId(body.id) : null;
      if (!parseDid(app) || !ref || ref.host !== "cloud" || typeof body?.accept !== "boolean") return fail("bad-request", "Send { app, id, accept }.", 400);
      const runner = this.ctx.exports.AppRunner.getByName(instanceName(app, { className: ref.name, name: ref.key }));
      const r: { ok: true } | { error: string; message: string; status: number } = await runner.platformAnswerInvite(user, body.accept);
      // Gone at the file (withdrawn, expired, deleted): gone from their Home too.
      if ("error" in r) {
        if (r.error === "no-invite") await this.ctx.exports.Inbox.getByName(user).removeInvite(app, body.id as string);
        return fail(r.error, r.message, r.status);
      }
      return json({ ok: true });
    }
    return fail("not-found", "Not found", 404);
  }
}

/** The few ops on a person's Drive, from a page's or a CLI's JSON; undefined for anything else. */
function driveOp(body: Record<string, unknown> | null): DriveOp | undefined {
  const str = (v: unknown) => (typeof v === "string" ? v : undefined);
  const op = str(body?.op);
  const app = str(body?.app);
  const id = str(body?.id);
  if ((op === "rename" || op === "move") && app && parseDid(app) && id) {
    if (op === "rename") return { op, app, id, name: body!.name, ...(body!.auto === true ? { auto: true } : {}) };
    return { op, app, id, folder: str(body!.folder) ?? ROOT };
  }
  if (op === "mkdir") return { op, name: body!.name, parent: str(body!.parent) ?? ROOT };
  if (op === "folder" && id) return { op, id, ...(body!.name !== undefined ? { name: body!.name } : {}), ...(str(body!.parent) !== undefined ? { parent: str(body!.parent) } : {}) };
  if (op === "rmdir" && id) return { op, id };
  return undefined;
}

class BodyTooBig extends Error {}

/** A JSON object body of at most `max` bytes: throws BodyTooBig past it, SyntaxError for anything not an object. */
async function objectBody(request: Request, max: number): Promise<Record<string, unknown>> {
  const raw = await readRequestCapped(request, max);
  if (!raw) throw new BodyTooBig();
  const v: unknown = JSON.parse(new TextDecoder().decode(raw));
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new SyntaxError("Not a JSON object.");
  return v as Record<string, unknown>;
}

/**
 * Whether `app` names an app the shell's AI serves: by its DID, or, an app opened from a URL, by its
 * normalized URL, the identity its grant and limit are kept under on the device too. Such an app has no cloud backend,
 * so only the shell's own calls name it.
 */
function aiApp(app: string): boolean {
  return !!parseDid(app) || normalizeAppUrl(app) === app;
}

/**
 * Settings' AI (the user's own): GET /ai (key saved?, each app's policy and
 * spend today), PUT|DELETE /ai/key, PUT /ai/apps (policies by app), GET
 * /ai/refused (an app server's call refused since a time), and POST
 * /ai/call, the shell's own model calls for an app.
 */
async function aiRoute(request: Request, path: string, user: string, env: Env, exports: any, waitUntil: (p: Promise<unknown>) => void): Promise<Response> {
  const account = exports.AiAccount.getByName(user);
  const body = () => objectBody(request, MAX_AI_REQUEST);
  try {
    if (path === "/ai" && request.method === "GET") return json(await account.summary());
    if (path === "/ai/refused" && request.method === "GET") {
      const url = new URL(request.url);
      const app = url.searchParams.get("app") ?? "";
      const since = Number(url.searchParams.get("since"));
      // Only an app server's calls are refused here, and an app from a URL has none (aiApp).
      if (!parseDid(app) || !Number.isFinite(since)) return fail("bad-request", "Name the app and a time.", 400);
      return json({ refused: await account.refusedSince(app, since) });
    }
    if (path === "/ai/key" && request.method === "PUT") {
      const { key } = await body();
      if (!isAiKey(key)) return fail("bad-key", "That doesn't look like an Anthropic API key (sk-ant-…).", 400);
      if (!env.APPOS_AI_KEYS_SECRET) return fail("unavailable", "This cloud can't store AI keys yet.", 503);
      const saved = await account.setKey(user, key);
      log("ai-key-saved", {});
      return json(saved);
    }
    if (path === "/ai/key" && request.method === "DELETE") {
      await account.clearKey();
      return json({ ok: true });
    }
    if (path === "/ai/apps" && request.method === "PUT") {
      const raw = await body();
      const patch: Record<string, AppPolicy | null> = {};
      for (const [did, v] of Object.entries(raw)) {
        const p = parsePolicy(v);
        if (!aiApp(did) || p === undefined) return fail("bad-policy", `Not a policy for ${did.slice(0, 80)}.`, 400);
        patch[did] = p;
      }
      if (Object.keys(patch).length > LIMITS.appsPerUser) return fail("bad-policy", "Too many apps at once.", 400);
      await account.setPolicies(user, patch);
      return json({ ok: true });
    }
    if (path === "/ai/call" && request.method === "POST") {
      const { app, model, options } = await body();
      if (typeof app !== "string" || !aiApp(app)) return fail("bad-did", "Name the app by its DID, or its URL for an app from a URL.", 400);
      const res = await modelCall(
        { modelId: typeof model === "string" ? `anthropic/${model}` : null, streaming: true, options, signal: request.signal },
        aiBudget(exports, user, app, waitUntil),
      );
      // An app from a URL by its origin and label, as error reports name it: never the URL's path.
      log("ai", { app: parseDid(app) ? app : urlAppReportId(app, await labelForUrl(app)), status: res.status, model, via: "shell" });
      return res;
    }
  } catch (e) {
    if (e instanceof BodyTooBig) return fail("too-big", "Send JSON, under 4 MB.", 413);
    if (e instanceof SyntaxError) return fail("bad-request", "Send a JSON object.", 400);
    throw e;
  }
  return fail("not-found", "Not found", 404);
}

/** How each refusal answers (workers/cloud/connections.ts): what the shell tells the person, or the app. */
const REFUSAL_STATUS: Record<RefusalCode, number> = {
  "bad-request": 400,
  "not-configured": 503,
  "not-connected": 403,
  "not-declared": 403,
  ask: 403,
  denied: 403,
  scope: 403,
  reconnect: 403,
  "too-large": 502,
  unavailable: 502,
  "no-caller": 403,
  "not-found": 404,
  host: 403,
};

/**
 * The person's connections (appos-examples/gallery/docs/01-spec/10-connections.md), for the shell. The credentials never leave the user's
 * ConnectionsAccount.
 *
 * - GET /connections: each provider (configured?, who it's connected as, each app's decision) and the custom ones.
 * - A provider's, for Settings: POST /connections/<provider>/connect { account? } (its sign-in URL; account is the
 *   handle to sign in as, where a provider needs one) and { code, state, iss? } (finish it), DELETE
 *   /connections/<provider> (disconnect), PUT /connections/<provider>/apps (decisions by DID).
 * - Custom ones, for appOS's own Add connection dialog: POST /connections/custom/probe { app, liveWorker?, url } (does the server sign
 *   people in itself?), POST /connections/custom { app, liveWorker?, url, label?, key? } (with the key the person
 *   typed there, or none), POST /connections/custom/oauth { app, liveWorker?, url, label? } (the server's sign-in
 *   URL) and { code, state, iss? } (finish it), DELETE /connections/custom/<id> (remove; with ?app= only that app's).
 * - An app frame's calls, which the shell relays with what the app's signed manifest declares: POST
 *   /connections/call { app, declared, id, request } and POST /connections/list { app, declared }.
 */
async function connectionsRoute(request: Request, path: string, user: string, env: Env, exports: any): Promise<Response> {
  const account = exports.GithubAccount.getByName(user);
  const body = () => objectBody(request, 2 * 1024 * 1024);
  const refused = (r: { refused: RefusalCode; message: string }) => fail(r.refused, r.message, REFUSAL_STATUS[r.refused] ?? 403);
  // A provider's sign-in and a custom server's both send the browser back to the page that asked: one of the shell's
  // own origins (the dashboard forwards the request at its own URL, and only writes from that origin).
  const origin = new URL(request.url).origin;
  const fromShell = () => shellOrigins(env).includes(origin);
  const runnerOf = (app: string, liveWorker: string) => {
    const ref = parseLiveWorkerId(liveWorker);
    return ref && ref.host === "cloud" ? { ref, stub: exports.AppRunner.getByName(instanceName(app, { className: ref.name, name: ref.key })) } : undefined;
  };
  /** What a custom connection is added for, as the shell names it: the app, and one of its files the person may write to. */
  const customInput = async (b: Record<string, unknown>): Promise<CustomInput | Response> => {
    const { app, liveWorker, url, label } = b;
    if (typeof app !== "string" || !parseDid(app)) return fail("bad-did", "Name the app by its DID.", 400);
    if (typeof url !== "string") return fail("bad-request", "Send { app, url }.", 400);
    if (liveWorker !== undefined) {
      const file = typeof liveWorker === "string" ? runnerOf(app, liveWorker) : undefined;
      if (!file) return fail("bad-request", "liveWorker is the id of one of the app's files in the appOS cloud.", 400);
      const no: { error: string; message: string } | null = await file.stub.platformConnectionRefusal({ app, className: file.ref.name, user });
      if (no) return fail(no.error, no.message, 403);
    }
    return { app, url, ...(typeof liveWorker === "string" ? { liveWorker } : {}), ...(typeof label === "string" ? { label } : {}) };
  };
  /** The connection, added: the file it is for keeps its id (AppRunner platformConnectionBind), or it is taken back. */
  const added = async (c: CustomSummary | { refused: RefusalCode; message: string }, via: string): Promise<Response> => {
    if ("refused" in c) return refused(c);
    if (c.liveWorker) {
      const file = runnerOf(c.app, c.liveWorker)!;
      const bound: { ok: true } | { error: string; message: string } = await file.stub.platformConnectionBind({ app: c.app, className: file.ref.name, user, id: c.id, label: c.label, url: c.url });
      if ("error" in bound) {
        await account.removeCustom(c.id);
        return fail(bound.error, bound.message, 403);
      }
    }
    log("connection-added", { app: c.app, via });
    return json({ id: c.id, label: c.label });
  };
  try {
    if (path === "/connections" && request.method === "GET") {
      const s = (await account.summary()) as ConnectionsSummary;
      // Uses name only the file's members now; who left is a count (membersOnly).
      const custom = await Promise.all(
        s.custom.map(async (c) => {
          const file = c.uses && c.liveWorker ? runnerOf(c.app, c.liveWorker) : undefined;
          if (!c.uses) return c;
          const members: string[] | null | undefined = file ? await file.stub.platformMemberIds({ app: c.app, className: file.ref.name }).catch(() => undefined) : undefined;
          return membersOnly(c, members ?? undefined);
        }),
      );
      return json({ ...s, custom });
    }
    if (path === "/connections/call" && request.method === "POST") {
      const { app, declared, id, request: call } = await body();
      if (typeof app !== "string" || !parseDid(app)) return fail("bad-did", "Name the app by its DID.", 400);
      const r: ConnectionResult = await account.call({ app, declared: parseConnections(declared) }, id, call);
      log("connection", { app, provider: typeof id === "string" && providerOf(id) ? id : "custom", via: "shell", ...("ok" in r ? { status: r.ok.status } : { refused: r.refused }) });
      return "ok" in r ? json(r.ok) : refused(r);
    }
    if (path === "/connections/list" && request.method === "POST") {
      const { app, declared } = await body();
      if (typeof app !== "string" || !parseDid(app)) return fail("bad-did", "Name the app by its DID.", 400);
      return json({ connections: await account.list({ app, declared: parseConnections(declared) }) });
    }
    if (path === "/connections/custom/probe" && request.method === "POST") {
      // The same checks as adding, first: the dialog opens only for a connection this person may add.
      const input = await customInput(await body());
      if (input instanceof Response) return input;
      const r: { oauth: boolean; signIn?: string } | { refused: RefusalCode; message: string } = await account.probeCustom(input.url);
      return "refused" in r ? refused(r) : json(r);
    }
    if (path === "/connections/custom" && request.method === "POST") {
      const b = await body();
      const input = await customInput(b);
      if (input instanceof Response) return input;
      if (b.key !== undefined && typeof b.key !== "string") return fail("bad-request", "key is a string.", 400);
      return added(await account.addCustom(user, input, b.key as string | undefined), "key");
    }
    if (path === "/connections/custom/oauth" && request.method === "POST") {
      const b = await body();
      if (b.code === undefined && b.state === undefined) {
        if (!fromShell()) return fail("bad-origin", "Add connections from appOS's own page.", 403);
        const input = await customInput(b);
        if (input instanceof Response) return input;
        const r: { url: string } | { refused: RefusalCode; message: string } = await account.startCustom(user, input, `${origin}/settings/connections`, typeof b.signIn === "string" ? b.signIn.slice(0, 253) : undefined);
        return "refused" in r ? refused(r) : json(r);
      }
      const { code, state, iss } = b;
      if (typeof code !== "string" || typeof state !== "string" || code.length > 4096 || state.length > 128) return fail("bad-request", "Send { code, state }.", 400);
      return added(await account.finishCustom(user, code, state, typeof iss === "string" ? iss.slice(0, 2048) : undefined), "oauth");
    }
    const custom = /^\/connections\/custom\/([^/]+)$/.exec(path);
    if (custom && request.method === "DELETE") {
      const id = custom[1]!;
      const app = new URL(request.url).searchParams.get("app") ?? undefined;
      if (!CUSTOM_ID.test(id)) return fail("not-found", "No such connection.", 404);
      const gone: { removed: boolean; app?: string; liveWorker?: string } = await account.removeCustom(id, app);
      if (gone.removed && gone.app && gone.liveWorker) await runnerOf(gone.app, gone.liveWorker)?.stub.platformConnectionUnbind({ id, user }).catch(() => {});
      if (gone.removed) log("connection-removed", { app: gone.app });
      if (gone.removed || app !== undefined) return json({ removed: gone.removed });
      // Not theirs: one somebody else added for a file of theirs, which its owner takes off the file (Settings).
      const shared = ((await account.summary()) as ConnectionsSummary).shared.find((c) => c.id === id);
      if (!shared) return json({ removed: false });
      const off: { removed: boolean } = (await runnerOf(shared.app, shared.liveWorker)?.stub.platformConnectionUnbind({ id, user })) ?? { removed: false };
      // The file is gone, or no longer lists it: nothing left to show.
      if (!off.removed) await account.forgetShared(id);
      else log("connection-removed", { app: shared.app, via: "owner" });
      return json({ removed: true });
    }
    const m = /^\/connections\/([a-z][a-z0-9-]{0,31})(\/connect|\/apps)?$/.exec(path);
    const provider = m ? providerOf(m[1]!) : undefined;
    if (!provider) return fail("not-found", "Not found", 404);
    if (!m![2] && request.method === "DELETE") {
      const out = await account.disconnect(provider.id);
      log("connection-disconnected", { provider: provider.id, revoked: out.revoked });
      return json(out);
    }
    if (m![2] === "/connect" && request.method === "POST") {
      if (!env.APPOS_AI_KEYS_SECRET) return fail("unavailable", `This cloud can't keep ${provider.label} sign-ins yet.`, 503);
      const { code, state, iss, account: as } = await body();
      if (code === undefined && state === undefined) {
        if (!fromShell()) return fail("bad-origin", `Connect ${provider.label} from appOS's own page.`, 403);
        const r: { url: string } | { refused: RefusalCode; message: string } = await account.startConnect(user, provider.id, `${origin}/settings/${provider.id}`, typeof as === "string" ? as.slice(0, 600) : undefined);
        return "refused" in r ? refused(r) : json(r);
      }
      if (typeof code !== "string" || typeof state !== "string" || code.length > 512 || state.length > 128) return fail("bad-request", "Send { code, state }.", 400);
      const r: { login: string } | { refused: RefusalCode; message: string } = await account.finishConnect(user, provider.id, code, state, typeof iss === "string" ? iss.slice(0, 2048) : undefined);
      if ("refused" in r) return refused(r);
      log("connection-connected", { provider: provider.id });
      return json(r);
    }
    if (m![2] === "/apps" && request.method === "PUT") {
      const raw = await body();
      const patch: Record<string, ConnectionPolicy | null> = {};
      for (const [did, v] of Object.entries(raw)) {
        const p = parseConnectionPolicy(v);
        if (!parseDid(did) || p === undefined) return fail("bad-policy", `Not a policy for ${did.slice(0, 80)}.`, 400);
        patch[did] = p;
      }
      if (Object.keys(patch).length > LIMITS.appsPerUser) return fail("bad-policy", "Too many apps at once.", 400);
      await account.setPolicies(user, provider.id, patch);
      return json({ ok: true });
    }
  } catch (e) {
    if (e instanceof BodyTooBig) return fail("too-big", "Send JSON, under 2 MB.", 413);
    if (e instanceof SyntaxError) return fail("bad-request", "Send a JSON object.", 400);
    throw e;
  }
  return fail("not-found", "Not found", 404);
}

export default {
  fetch(): Response {
    // No public route: the cloud is reached only through service bindings.
    return new Response("Not found\n", { status: 404 });
  },
  /**
   * The cloud's cleanup (wrangler.jsonc triggers): OAuth client registrations no consent page has used for 90 days
   * go. A dry run (OAUTH_RETENTION anything but "delete") only counts them, in the log.
   */
  async scheduled(_event: unknown, env: Env, ctx: { exports: any }): Promise<void> {
    const dry = env.OAUTH_RETENTION !== "delete";
    const r = await ctx.exports.OAuthClients.getByName("dcr").sweep(dry);
    log("retention", { what: "oauth-registrations", dry, ...r });
  },
};
