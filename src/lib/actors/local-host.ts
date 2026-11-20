// The "local" actor host: actors that run on the user's own machine (a
// paired nomOS host on their Mac), not in the appOS cloud
// (01-spec/08-web-actors.md, "Hosts"). The shell registers one once the user
// pairs a host (Settings → Local actor host).
//
// Wire (base = the paired URL + /appos-host/v1). Every request carries:
//   authorization: Bearer <app token>   minted by the appOS cloud for this
//                                       user and app; the host verifies it
//                                       with the cloud's public keys
//   x-appos-host-key: <pairing key>     the host's secret, from pairing
//
//   POST /pair                    pins the host's owner (first call) → { owner }
//   GET  /actors                  this app's actors there → { actors }
//   POST /actors/<Class>          a new actor → 201 { id, name, role }
//   PUT  /bundles/<hash>          the signed bundle (.swbn); the host checks it
//   *    /actor/<id>/<rest>       one actor: _rpc, _info, or its fetch handler
//
// Requests for an app's actor code send x-appos-client-hash (the bundle's
// SHA-512). The host answers 409 bundle-unknown once per new build; this
// sends the bundle and asks again. The host runs only code the bundle's own
// signature vouches for, under the DID the token names.
//
// Pure: no DOM, no IndexedDB. The shell's wiring is local-pairing.ts.
import { actorId, type ActorRef } from "./model";
import type { ActorEntry, ActorHost, ActorHostRequest, HostedApp } from "./hosts";
import { innerBundle, sha512 } from "../swbn/integrity";
import { didKeyFor } from "../swbn/identity";

export const HOST_KEY_HEADER = "x-appos-host-key";
export const HOST_API = "/appos-host/v1";
/**
 * The app pairing tokens name: a did:key of the all-zero key, which no one
 * can sign for, so no bundle ever runs as it. Pairing only proves the user.
 */
export const PAIRING_DID = didKeyFor(new Uint8Array(32));

export interface LocalHostConfig {
  /** The host's origin, https (http only for localhost). */
  url: string;
  /** The pairing key the host showed. */
  key: string;
}

export interface LocalHostDeps {
  /** An app token for `did`, minted by the appOS cloud for the signed-in user. */
  token(did: string, fresh?: boolean): Promise<string>;
  signedIn(): Promise<boolean>;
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

/** A host URL the shell may pair with: https, or http on localhost. Its origin, or undefined. */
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

/** A pairing key as the host makes them: 32+ url-safe characters. */
export const isHostKey = (k: unknown): k is string => typeof k === "string" && /^[A-Za-z0-9_-]{32,128}$/.test(k);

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
  readonly #key: string;
  readonly #deps: LocalHostDeps;

  constructor(config: LocalHostConfig, deps: LocalHostDeps) {
    const origin = hostOrigin(config.url);
    if (!origin) throw new Error("A local host is https (or http on localhost).");
    if (!isHostKey(config.key)) throw new Error("That is not a pairing key.");
    this.#origin = origin;
    this.#key = config.key;
    this.#deps = deps;
  }

  get origin() {
    return this.#origin;
  }

  available(): Promise<boolean> {
    // Tokens come from the cloud, so local actors need the user signed in.
    return this.#deps.signedIn();
  }

  /** Pins this user as the host's owner (first pairing), or checks they are. */
  async pair(): Promise<{ owner: string; host?: string }> {
    const res = await this.#send({ did: PAIRING_DID }, "POST", "/pair");
    if (!res.ok) throw await errorOf(res);
    return (await res.json()) as { owner: string; host?: string };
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
    headers.set(HOST_KEY_HEADER, this.#key);
    if (hash) headers.set("x-appos-client-hash", hash);
    const body = method === "GET" || method === "HEAD" ? undefined : req?.body;
    const url = `${this.#origin}${HOST_API}${path}`;
    const once = async (fresh: boolean) => {
      headers.set("authorization", `Bearer ${await this.#deps.token(app.did, fresh)}`);
      return doFetch(url, { method, headers, body, credentials: "omit", cache: "no-store", redirect: "error", signal: req?.signal });
    };
    const res = await once(false);
    // An expired or rotated token: once more with a new one.
    return res.status === 401 ? once(true) : res;
  }
}

async function errorOf(res: Response): Promise<LocalHostError> {
  const body = (await res.json().catch(() => null)) as { error?: string; message?: string } | null;
  return new LocalHostError(body?.error ?? "host-error", body?.message ?? `The local host answered ${res.status}.`, res.status);
}
