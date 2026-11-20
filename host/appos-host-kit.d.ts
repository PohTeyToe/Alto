// Types of the appOS host kit (host/kit.ts, built by `pnpm host:kit`).
// Kept by hand next to the source; tests/unit/host-kit.test.ts checks that
// every name here is exported by the built module and the other way round.

// --- App tokens (cloud/token.ts)
export declare const TOKEN_ISSUER: "appos-cloud";
export declare const TOKEN_LIFETIME_S: number;
export interface AppTokenClaims {
  iss: string;
  /** The appOS user id. */
  sub: string;
  /** The app's DID. */
  aud: string;
  /** The origin label of the app's DID. */
  lbl: string;
  scope: string;
  iat: number;
  exp: number;
  jti: string;
}
export interface SigningKey {
  kid: string;
  privateKey: CryptoKey;
}
export interface VerifyingKey {
  kid: string;
  publicKey: CryptoKey;
}
export declare class TokenError extends Error {
  code: string;
}
export declare function mintAppToken(
  key: SigningKey,
  claims: { sub: string; aud: string; lbl: string },
  now?: number,
): Promise<{ token: string; claims: AppTokenClaims }>;
/** Signature, type, issuer, scope and lifetime; the caller checks lbl and aud. */
export declare function verifyAppToken(token: string, keys: VerifyingKey[], now?: number): Promise<AppTokenClaims>;
export declare function generatePlatformKey(): Promise<{ kid: string; privateJwk: JsonWebKey; publicJwk: JsonWebKey }>;
export declare function importSigningKey(kid: string, jwk: JsonWebKey): Promise<SigningKey>;
export declare function importVerifyingKey(kid: string, jwk: JsonWebKey): Promise<VerifyingKey>;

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
export declare function actorId(ref: ActorRef): string;
export declare function parseActorId(id: unknown): ActorRef | undefined;
export declare function isRole(r: unknown): r is Role;
export interface ActorEntry {
  id: string;
  name: string;
  role: Role;
  url?: string;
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
  available(app: HostedApp): Promise<boolean>;
  create(app: HostedApp, name: string): Promise<{ id: string }>;
  list(app: HostedApp): Promise<ActorEntry[]>;
  fetch(app: HostedApp, ref: ActorRef, req: ActorHostRequest): Promise<Response>;
}
export interface CloudSide {
  fetch(path: string, init: { method: string; headers?: Headers; body?: ArrayBuffer; signal?: AbortSignal }): Promise<Response>;
  signedIn(): Promise<boolean>;
  link(id: string): Promise<string>;
}
export declare function registerActorHost(host: ActorHost): () => void;
export declare function routeActor(app: HostedApp, req: ActorHostRequest, cloud: CloudSide): Promise<Response | undefined>;

// --- The shell's local host client (src/lib/actors/local-host.ts)
export declare const HOST_API: "/appos-host/v1";
export declare const HOST_KEY_HEADER: "x-appos-host-key";
export declare const PAIRING_DID: string;
export declare function hostOrigin(raw: unknown): string | undefined;
export declare function isHostKey(k: unknown): k is string;
export declare class LocalHostError extends Error {
  readonly code: string;
  readonly status: number;
}
export declare class LocalActorHost implements ActorHost {
  readonly id: "local";
  constructor(
    config: { url: string; key: string },
    deps: { token(did: string, fresh?: boolean): Promise<string>; signedIn(): Promise<boolean>; fetch?: typeof fetch },
  );
  readonly origin: string;
  available(): Promise<boolean>;
  pair(): Promise<{ owner: string; host?: string }>;
  create(app: HostedApp, name: string): Promise<{ id: string }>;
  list(app: HostedApp): Promise<ActorEntry[]>;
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
