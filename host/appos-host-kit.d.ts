// Types of the appOS host kit (host/kit.ts, built by `pnpm host:kit`).
// Kept by hand next to the source; tests/unit/host-kit.test.ts checks that
// every name here is exported by the built module and the other way round.

// --- Identity (src/lib/swbn/identity.ts)
export declare function didKeyFor(raw: Uint8Array): string;
export declare function labelForId(id: string): Promise<string>;
export declare function parseDid(id: unknown): { method: "key" | "web" | "plc"; id: string } | undefined;

// --- Bundles (cloud/deploy.ts)
export interface Release {
  version?: string;
  build?: number;
}
export interface VerifiedIdentity {
  id: string;
  method: "key" | "web" | "plc";
  signers: string[];
  keys: string[];
  pinnedKeys: string[];
  keysChanged: boolean;
  sources: string[];
  verifiedAt: number;
  offline?: boolean;
  handle?: string;
}
export interface Deployed {
  did: string;
  label: string;
  /** SHA-512 of the inner .wbn, hex. */
  bundleHash: string;
  version: string;
  build?: number;
  highest: Release | string;
  identity: VerifiedIdentity;
  backend: { main: string; classes: string[] };
  update?: string;
  network: "none" | string[];
  /** SHA-256 of the actor module, hex. */
  codeHash: string;
  deployedAt: number;
}
export declare const MAX_BUNDLE_BYTES: number;
export declare class DeployError extends Error {
  readonly code: string;
  readonly status: number;
}
/**
 * The cloud's deploy checks: signatures, appos.did, label, the DID's keys
 * (pinned over `previous`), no downgrade, and the actor module's text.
 */
export declare function verifyDeploy(
  bytes: Uint8Array,
  previous: Deployed | undefined,
  options?: { fetcher?: (url: string) => Promise<Response>; now?: number },
): Promise<{ record: Deployed; code: string; swbn: Uint8Array }>;
export declare function releaseOf(d: { version: string; build?: number }): Release;
export declare function releaseLess(a: Release | string | undefined, b: Release | string | undefined): boolean;

// --- The actor wrapper (cloud/runtime.ts)
export declare const RUNTIME_VERSION: string;
export declare const RESERVED_METHODS: string[];
/** "appos.js" (the wrapper, exporting each class) and "app.js" (the app's module). */
export declare function backendModules(code: string, classes: string[]): Record<string, { js: string }>;

// --- Actors (src/lib/actors/model.ts, hosts.ts)
export declare const ROLES: readonly ["owner", "editor", "viewer"];
export type Role = "owner" | "editor" | "viewer";
export interface Claims {
  app: string;
  user: string;
  roles: Role[];
}
export interface ActorRef {
  host: string;
  name: string;
  key: string;
}
/** "cloud": the appOS cloud's name in actor ids. Other hosts are named by their URL's host. */
export declare const CLOUD: "cloud";
/** "<host>-<Class>-<key>", as apps see it. */
export declare function actorId(ref: ActorRef): string;
export declare function parseActorId(id: unknown): ActorRef | undefined;
/** "<Class>-<key>": an id on a host's own wire, without the host. */
export declare function hostActorId(ref: Omit<ActorRef, "host">): string;
export declare function parseHostActorId(id: unknown): Omit<ActorRef, "host"> | undefined;
export declare function isRole(r: unknown): r is Role;
export interface ActorEntry {
  id: string;
  name: string;
  role: Role;
  url?: string;
  home?: true;
}
export interface ActorHostRequest {
  method: string;
  path: string;
  headers: Headers;
  body?: ArrayBuffer;
  signal?: AbortSignal;
}
export interface HostedApp {
  did: string;
  bundle?: ArrayBuffer;
}
export interface ActorHost {
  readonly id: string;
  create(app: HostedApp, name: string, opts?: { home?: boolean }): Promise<{ id: string }>;
  list(app: HostedApp): Promise<ActorEntry[]>;
  files(): Promise<HostFile[]>;
  fetch(app: HostedApp, ref: ActorRef, req: ActorHostRequest): Promise<Response>;
}
export interface AppRef {
  did: string;
  name?: string;
  src: string;
}
export interface HostFile extends ActorEntry {
  app: AppRef;
}
export interface CloudSide {
  fetch(path: string, init: { method: string; headers?: Headers; body?: ArrayBuffer; signal?: AbortSignal }): Promise<Response>;
  signedIn(): Promise<boolean>;
  declared(): Promise<boolean>;
  link(id: string): Promise<string>;
}
export declare function registerActorHost(host: ActorHost): () => void;
export declare function setDefaultActorHost(id: string | undefined): void;
export declare function routeActor(app: HostedApp, req: ActorHostRequest, cloud: CloudSide): Promise<Response | undefined>;
export declare function createActor(
  app: HostedApp,
  name: string,
  cloud: CloudSide,
  opts?: { home?: boolean; host?: string; headers?: Headers; signal?: AbortSignal },
): Promise<Response>;

// --- The shell's host client (src/lib/actors/host-client.ts)
export declare const HOST_API: "/appos-host/v1";
export declare const AUTHORIZE_PATH: "/appos-host/authorize";
export declare const APP_HEADER: "x-appos-app";
export declare function hostOrigin(raw: unknown): string | undefined;
export declare function isHostToken(t: unknown): t is string;
export declare function newAuthorization(): Promise<{ verifier: string; challenge: string; state: string }>;
export declare function authorizeUrl(host: string, p: { clientId: string; redirectUri: string; challenge: string; state: string }): string;
export declare function newDpopKey(): Promise<CryptoKeyPair>;
export declare function dpopProof(key: CryptoKeyPair, method: string, url: string, accessToken?: string): Promise<string>;
export declare function redeemCode(
  host: string,
  p: { code: string; verifier: string; clientId: string; redirectUri: string; key: CryptoKeyPair },
  doFetch?: typeof fetch,
): Promise<string>;
export declare function revokeHostToken(host: string, token: string, key: CryptoKeyPair, doFetch?: typeof fetch): Promise<void>;
export declare class HostError extends Error {
  readonly code: string;
  readonly status: number;
}
export declare class ActorHostClient implements ActorHost {
  /** The host's name in actor ids: its URL's host. */
  readonly id: string;
  constructor(config: { url: string; token: string; key: CryptoKeyPair }, deps?: { fetch?: typeof fetch });
  readonly origin: string;
  create(app: HostedApp, name: string, opts?: { home?: boolean }): Promise<{ id: string }>;
  list(app: HostedApp): Promise<ActorEntry[]>;
  files(): Promise<HostFile[]>;
  fetch(app: HostedApp, ref: ActorRef, req: ActorHostRequest): Promise<Response>;
}

// --- Test helpers: signed bundles
export interface Signer {
  key: { type: "ed25519" | "ecdsa-p256"; raw: Uint8Array };
  sign(data: Uint8Array): Promise<Uint8Array>;
}
export declare function webCryptoSigner(privateKey: CryptoKey, publicRaw: Uint8Array): Signer;
export declare function signBundle(bytes: Uint8Array, webBundleId: string, signers: Signer[]): Promise<Uint8Array>;
export declare function innerBundle(bytes: Uint8Array): Uint8Array;
export declare function sha512Hex(bytes: Uint8Array): Promise<string>;
export declare function packFiles(files: { path: string; body: Uint8Array | string }[]): Uint8Array;

export declare const KIT_VERSION: number;
