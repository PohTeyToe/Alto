// The "local" actor host: actors that run on the user's own machine (a host
// like nomOS on their Mac), not in the appOS cloud (01-spec/08-web-actors.md,
// "Hosts"). The shell registers one once the user adds a host (Settings →
// Local actor host).
//
// A host is its own OAuth authorization server, and any shell is a public
// client with no registration: its client_id is the URL of its client
// metadata document (OAuth Client ID Metadata Document, as ATProto does it),
// e.g. https://appos.example/oauth-client.json:
//
//   { client_id, client_name, client_uri, redirect_uris: [...],
//     dpop_bound_access_tokens: true, token_endpoint_auth_method: "none" }
//
// Adding a host is an authorization code flow with PKCE (S256) and DPoP:
//
//   GET  <host>/appos-host/authorize?response_type=code&client_id=<doc URL>
//        &redirect_uri=<one of its redirect_uris>&code_challenge=…
//        &code_challenge_method=S256&state=…
//        the host fetches the document, signs its user in however it likes,
//        asks them ("<client_name> (<origin>) wants to run apps here"), and
//        redirects back with ?code=…&state=… (or ?error=…&state=…)
//   POST <host>/appos-host/v1/token   (form: grant_type=authorization_code,
//        code, code_verifier, client_id, redirect_uri; a DPoP proof)
//        → { access_token, token_type: "DPoP" }, bound to the proof's key
//   DELETE <host>/appos-host/v1/token  (with the token) revokes it
//
// The DPoP key is the shell's own (ES256, its private half not extractable,
// kept with the token), so a token that leaks is no use anywhere else.
//
// The actor API (base = <host>/appos-host/v1). Every request carries:
//   authorization: DPoP <host token>     this shell's, from the flow above
//   dpop: <proof>                        for this method and URL, with ath
//   x-appos-app: <app DID>               the app the shell is running (it
//                                        verified the bundle's signature)
//
//   GET  /actors                  this app's actors there → { actors }
//   POST /actors/<Class>          a new actor → 201 { id, name, role }
//   PUT  /bundles/<hash>          the signed bundle (.swbn); the host checks it
//   *    /actor/<id>/<rest>       one actor: _rpc, _info, or its fetch handler
//
// Requests for an app's actor code send x-appos-client-hash (the bundle's
// SHA-512). The host answers 409 bundle-unknown once per new build; this
// sends the bundle and asks again. The host runs only code the bundle's own
// signature vouches for, under the DID the shell names, and keeps each app's
// actors apart. Who the user is, is the host's own business: no appOS
// account is involved.
//
// The host token stays in the shell. App frames never see it.
//
// Pure: no DOM, no IndexedDB. The shell's wiring is local-hosts.ts.
import { actorId, type ActorRef } from "./model";
import type { ActorEntry, ActorHost, ActorHostRequest, HostedApp } from "./hosts";
import { innerBundle, sha512 } from "../swbn/integrity";

export const HOST_API = "/appos-host/v1";
export const AUTHORIZE_PATH = "/appos-host/authorize";
export const APP_HEADER = "x-appos-app";

export interface LocalHostConfig {
  /** The host's origin, https (http only for localhost). */
  url: string;
  /** This shell's host token. */
  token: string;
  /** The DPoP key the token is bound to (ES256). */
  key: CryptoKeyPair;
}

export interface LocalHostDeps {
  fetch?: typeof fetch;
}

/** The app as the local host needs it: its DID and signed bundle. */
export type LocalApp = HostedApp & { bundle?: ArrayBuffer };

export class LocalHostError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status = 502,
  ) {
    super(message);
  }
}

/** A host URL the shell may add: https, or http on localhost. Its origin, or undefined. */
export function hostOrigin(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return undefined;
  }
  const loopback = url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]";
  if (url.protocol !== "https:" && !(url.protocol === "http:" && loopback)) return undefined;
  if (url.username || url.password) return undefined;
  return url.origin;
}

/** A host token as hosts hand them out: opaque, url-safe. */
export const isHostToken = (t: unknown): t is string => typeof t === "string" && /^[A-Za-z0-9_-]{32,256}$/.test(t);

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
const enc = new TextEncoder();
const b64json = (v: unknown) => b64url(enc.encode(JSON.stringify(v)));

/** A new DPoP key: ES256, the private half never leaves WebCrypto. */
export function newDpopKey(): Promise<CryptoKeyPair> {
  return crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]) as Promise<CryptoKeyPair>;
}

/** A DPoP proof (RFC 9449) for one request: its method and URL (no query), and `ath` with an access token. */
export async function dpopProof(key: CryptoKeyPair, method: string, url: string, accessToken?: string): Promise<string> {
  const { kty, crv, x, y } = (await crypto.subtle.exportKey("jwk", key.publicKey)) as JsonWebKey;
  const u = new URL(url);
  const payload: Record<string, unknown> = {
    jti: b64url(crypto.getRandomValues(new Uint8Array(16))),
    htm: method.toUpperCase(),
    htu: u.origin + u.pathname,
    iat: Math.floor(Date.now() / 1000),
  };
  if (accessToken) payload.ath = b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(accessToken))));
  const input = `${b64json({ typ: "dpop+jwt", alg: "ES256", jwk: { kty, crv, x, y } })}.${b64json(payload)}`;
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key.privateKey, enc.encode(input)));
  return `${input}.${b64url(sig)}`;
}

/** A PKCE pair (S256) and a state for one authorization. */
export async function newAuthorization(): Promise<{ verifier: string; challenge: string; state: string }> {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
  return { verifier, challenge, state: b64url(crypto.getRandomValues(new Uint8Array(16))) };
}

/** Where the shell sends the user to approve it on the host. */
export function authorizeUrl(host: string, p: { clientId: string; redirectUri: string; challenge: string; state: string }): string {
  const origin = hostOrigin(host);
  if (!origin) throw new Error("A local host is https (or http on localhost).");
  const q = new URLSearchParams({
    response_type: "code",
    client_id: p.clientId,
    redirect_uri: p.redirectUri,
    code_challenge: p.challenge,
    code_challenge_method: "S256",
    state: p.state,
  });
  return `${origin}${AUTHORIZE_PATH}?${q}`;
}

/** Trades the code the host redirected back with for this shell's host token, bound to `key`. */
export async function redeemCode(
  host: string,
  p: { code: string; verifier: string; clientId: string; redirectUri: string; key: CryptoKeyPair },
  doFetch: typeof fetch = fetch,
): Promise<string> {
  const origin = hostOrigin(host);
  if (!origin) throw new Error("A local host is https (or http on localhost).");
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code: p.code,
    code_verifier: p.verifier,
    client_id: p.clientId,
    redirect_uri: p.redirectUri,
  });
  const url = `${origin}${HOST_API}/token`;
  const res = await doFetch(url, {
    method: "POST",
    body,
    headers: { dpop: await dpopProof(p.key, "POST", url) },
    credentials: "omit",
    cache: "no-store",
    redirect: "error",
  });
  if (!res.ok) throw await errorOf(res);
  const out = (await res.json().catch(() => null)) as { access_token?: unknown } | null;
  if (!isHostToken(out?.access_token)) throw new LocalHostError("bad-token", "The host sent no usable token.");
  return out.access_token;
}

/** Revokes a host token (removing the host). */
export async function revokeHostToken(host: string, token: string, key: CryptoKeyPair, doFetch: typeof fetch = fetch): Promise<void> {
  const origin = hostOrigin(host);
  if (!origin) return;
  const url = `${origin}${HOST_API}/token`;
  const res = await doFetch(url, {
    method: "DELETE",
    headers: { authorization: `DPoP ${token}`, dpop: await dpopProof(key, "DELETE", url, token) },
    credentials: "omit",
    cache: "no-store",
    redirect: "error",
  });
  if (!res.ok && res.status !== 401) throw await errorOf(res);
}

const hashes = new WeakMap<ArrayBuffer, Promise<string>>();
async function hashOf(bundle: ArrayBuffer): Promise<string> {
  let h = hashes.get(bundle);
  if (!h) {
    h = sha512(innerBundle(new Uint8Array(bundle))).then((d) => [...d].map((b) => b.toString(16).padStart(2, "0")).join(""));
    hashes.set(bundle, h);
  }
  return h;
}

const jsonError = (status: number, error: string, message: string) =>
  new Response(JSON.stringify({ error, message }), { status, headers: { "content-type": "application/json" } });

export class LocalActorHost implements ActorHost {
  readonly id = "local";
  readonly #origin: string;
  readonly #token: string;
  readonly #key: CryptoKeyPair;
  readonly #deps: LocalHostDeps;

  constructor(config: LocalHostConfig, deps: LocalHostDeps = {}) {
    const origin = hostOrigin(config.url);
    if (!origin) throw new Error("A local host is https (or http on localhost).");
    if (!isHostToken(config.token)) throw new Error("That is not a host token.");
    this.#origin = origin;
    this.#token = config.token;
    this.#key = config.key;
    this.#deps = deps;
  }

  get origin() {
    return this.#origin;
  }

  async available(): Promise<boolean> {
    return true;
  }

  async create(app: LocalApp, name: string): Promise<{ id: string }> {
    const res = await this.#withBundle(app, "POST", `/actors/${name}`);
    if (!res.ok) throw await errorOf(res);
    const { id } = (await res.json()) as { id: string };
    return { id };
  }

  async list(app: LocalApp): Promise<ActorEntry[]> {
    const res = await this.#send(app, "GET", "/actors");
    if (!res.ok) throw await errorOf(res);
    return ((await res.json()) as { actors: ActorEntry[] }).actors;
  }

  async fetch(app: LocalApp, ref: ActorRef, req: ActorHostRequest): Promise<Response> {
    try {
      return await this.#withBundle(app, req.method, `/actor/${actorId(ref)}${req.path}`, req);
    } catch (e) {
      if (req.signal?.aborted) throw e;
      return e instanceof LocalHostError ? jsonError(e.status, e.code, e.message) : jsonError(503, "no-host", `The local host didn't answer: ${String(e)}`);
    }
  }

  /** A request that runs the app's code: sends the bundle once if the host asks for it. */
  async #withBundle(app: LocalApp, method: string, path: string, req?: ActorHostRequest): Promise<Response> {
    const hash = app.bundle ? await hashOf(app.bundle) : undefined;
    const go = () => this.#send(app, method, path, req, hash);
    let res = await go();
    if (res.status === 409 && app.bundle && hash) {
      const body = (await res.clone().json().catch(() => null)) as { error?: string } | null;
      if (body?.error === "bundle-unknown") {
        await this.#upload(app, hash);
        res = await go();
      }
    }
    return res;
  }

  async #upload(app: LocalApp, hash: string) {
    const res = await this.#send(app, "PUT", `/bundles/${hash}`, { headers: new Headers({ "content-type": "application/octet-stream" }), body: app.bundle });
    if (!res.ok) throw await errorOf(res);
  }

  async #send(app: HostedApp, method: string, path: string, req?: Partial<ActorHostRequest>, hash?: string): Promise<Response> {
    const doFetch = this.#deps.fetch ?? fetch;
    const headers = new Headers(req?.headers);
    // Set last: nothing the app sent overrides who the shell says it is.
    for (const k of [...headers.keys()]) if (k === "authorization" || k === "dpop" || k.startsWith("x-appos-")) headers.delete(k);
    const url = `${this.#origin}${HOST_API}${path}`;
    headers.set("authorization", `DPoP ${this.#token}`);
    headers.set("dpop", await dpopProof(this.#key, method, url, this.#token));
    headers.set(APP_HEADER, app.did);
    if (hash) headers.set("x-appos-client-hash", hash);
    const body = method === "GET" || method === "HEAD" ? undefined : req?.body;
    return doFetch(url, { method, headers, body, credentials: "omit", cache: "no-store", redirect: "error", signal: req?.signal });
  }
}

async function errorOf(res: Response): Promise<LocalHostError> {
  const body = (await res.json().catch(() => null)) as { error?: string; message?: string; error_description?: string } | null;
  return new LocalHostError(body?.error ?? "host-error", body?.message ?? body?.error_description ?? `The local host answered ${res.status}.`, res.status);
}
