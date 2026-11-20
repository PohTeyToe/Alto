// The shell's local actor host client (src/lib/actors/local-host.ts) against
// a fake host: credentials it sends, the bundle round, token refresh, errors,
// and the router placing an actor on it. The host side's own tests (and the
// end-to-end run with a real host) are nomOS's (apps/web/server/appos-host).
import { describe, expect, it } from "vitest";
import { registerActorHost, routeActor, type ActorHostRequest, type CloudSide } from "../../src/lib/actors/hosts";
import { HOST_KEY_HEADER, LocalActorHost, PAIRING_DID, hostOrigin, isHostKey } from "../../src/lib/actors/local-host";
import { parseDid } from "../../src/lib/swbn/identity";
import { makeApp, newSigner } from "../cloud/apps";

const KEY = "k".repeat(43);
const URL_ = "https://home.example.com";

interface Seen {
  method: string;
  path: string;
  key: string | null;
  auth: string | null;
  hash: string | null;
  credentials?: RequestCredentials;
  bytes: number;
}

/** A host that wants the bundle once, then answers. */
function fakeHost({ expireFirst = false } = {}) {
  const seen: Seen[] = [];
  const bundles = new Set<string>();
  let expired = expireFirst;
  const hostFetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input));
    const h = new Headers(init.headers);
    const body = init.body as ArrayBuffer | undefined;
    seen.push({
      method: init.method ?? "GET",
      path: url.pathname + url.search,
      key: h.get(HOST_KEY_HEADER),
      auth: h.get("authorization"),
      hash: h.get("x-appos-client-hash"),
      credentials: init.credentials,
      bytes: body?.byteLength ?? 0,
    });
    if (expired) {
      expired = false;
      return Response.json({ error: "bad-token", message: "token expired" }, { status: 401 });
    }
    const path = url.pathname.replace("/appos-host/v1", "");
    if (path === "/pair") return Response.json({ owner: "u1", host: "test" });
    if (path.startsWith("/bundles/")) {
      bundles.add(path.slice("/bundles/".length));
      return Response.json({ ok: true });
    }
    const hash = h.get("x-appos-client-hash") ?? "";
    if (!bundles.has(hash)) return Response.json({ error: "bundle-unknown", hash }, { status: 409 });
    if (path === "/actors/Board") return Response.json({ id: "local-Board-k1", name: "Board", role: "owner" }, { status: 201 });
    if (path === "/actors/Nope") return Response.json({ error: "no-class", message: "No actor Nope." }, { status: 404 });
    if (path === "/actor/local-Board-k1/_rpc") return Response.json({ result: { user: "u1", roles: ["owner"] } });
    return Response.json({ error: "not-found" }, { status: 404 });
  }) as typeof globalThis.fetch;
  return { seen, fetch: hostFetch };
}

function deps(fetch: typeof globalThis.fetch, signedIn = true) {
  const tokens: string[] = [];
  return {
    tokens,
    deps: {
      fetch,
      signedIn: async () => signedIn,
      token: async (did: string, fresh?: boolean) => {
        tokens.push(`${did}${fresh ? " fresh" : ""}`);
        return `tok-${tokens.length}`;
      },
    },
  };
}

const req = (method: string, path: string, body?: unknown): ActorHostRequest => ({
  method,
  path,
  headers: new Headers({ "content-type": "application/json" }),
  body: body === undefined ? undefined : (new TextEncoder().encode(JSON.stringify(body)).buffer as ArrayBuffer),
});

const cloud = (signedIn = true): CloudSide => ({
  fetch: async () => Response.json({ actors: [] }),
  signedIn: async () => signedIn,
  link: async (id) => `https://appos.test/a/app/${id}`,
});

describe("pairing input", () => {
  it("takes https hosts (http only on loopback) and url-safe keys", () => {
    expect(hostOrigin("https://home.example.com/some/path")).toBe("https://home.example.com");
    expect(hostOrigin("http://localhost:8787")).toBe("http://localhost:8787");
    expect(hostOrigin("http://home.example.com")).toBeUndefined();
    expect(hostOrigin("https://user:pw@home.example.com")).toBeUndefined();
    expect(hostOrigin("javascript:alert(1)")).toBeUndefined();
    expect(isHostKey(KEY)).toBe(true);
    expect(isHostKey("short")).toBe(false);
    expect(isHostKey("k".repeat(40) + " x")).toBe(false);
    expect(() => new LocalActorHost({ url: "http://evil.example", key: KEY }, deps(fetch).deps)).toThrow();
  });

  it("pairs with a token for the pairing DID, a DID nothing can sign for", async () => {
    expect(parseDid(PAIRING_DID)?.method).toBe("key");
    const host = fakeHost();
    const d = deps(host.fetch);
    expect(await new LocalActorHost({ url: URL_, key: KEY }, d.deps).pair()).toEqual({ owner: "u1", host: "test" });
    expect(d.tokens).toEqual([PAIRING_DID]);
    expect(host.seen[0]).toMatchObject({ method: "POST", path: "/appos-host/v1/pair", key: KEY, auth: "Bearer tok-1", credentials: "omit" });
  });
});

describe("LocalActorHost", () => {
  it("sends the bundle when the host asks, then runs the request; every request carries key and token", async () => {
    const signer = await newSigner();
    const { swbn, did, hash } = await makeApp({ signer, version: "1.0.0", classes: ["Board"] });
    const app = { did, bundle: swbn.slice().buffer as ArrayBuffer };
    const host = fakeHost();
    const d = deps(host.fetch);
    const local = new LocalActorHost({ url: URL_, key: KEY }, d.deps);
    expect(await local.create(app, "Board")).toEqual({ id: "local-Board-k1" });
    expect(host.seen.map((s) => `${s.method} ${s.path}`)).toEqual([
      "POST /appos-host/v1/actors/Board",
      `PUT /appos-host/v1/bundles/${hash}`,
      "POST /appos-host/v1/actors/Board",
    ]);
    expect(host.seen.every((s) => s.key === KEY && s.auth?.startsWith("Bearer ") && s.credentials === "omit")).toBe(true);
    expect(host.seen[0].hash).toBe(hash);
    expect(host.seen[1].bytes).toBe(swbn.byteLength);
    expect(d.tokens.every((t) => t === did)).toBe(true);
    // The host has it now: no second upload.
    const res = await local.fetch(app, { host: "local", name: "Board", key: "k1" }, req("POST", "/_rpc", { method: "identity", args: [] }));
    expect(await res.json()).toEqual({ result: { user: "u1", roles: ["owner"] } });
    expect(host.seen.at(-1)?.path).toBe("/appos-host/v1/actor/local-Board-k1/_rpc");
    expect(host.seen.filter((s) => s.method === "PUT")).toHaveLength(1);
  });

  it("asks for a fresh token once on 401", async () => {
    const host = fakeHost({ expireFirst: true });
    const d = deps(host.fetch);
    await new LocalActorHost({ url: URL_, key: KEY }, d.deps).pair();
    expect(d.tokens).toEqual([PAIRING_DID, `${PAIRING_DID} fresh`]);
    expect(host.seen.map((s) => s.auth)).toEqual(["Bearer tok-1", "Bearer tok-2"]);
  });

  it("is available only while signed in; a host that doesn't answer is a 503", async () => {
    const down = (async () => {
      throw new TypeError("fetch failed");
    }) as typeof fetch;
    const out = new LocalActorHost({ url: URL_, key: KEY }, deps(down, false).deps);
    expect(await out.available()).toBe(false);
    const res = await out.fetch({ did: "x" }, { host: "local", name: "Board", key: "k1" }, req("GET", "/_info"));
    expect(res.status).toBe(503);
    expect(((await res.json()) as { error: string }).error).toBe("no-host");
  });
});

describe("the router with a paired host", () => {
  it("places local actors there, and passes on the host's refusals", async () => {
    const signer = await newSigner();
    const { swbn, did } = await makeApp({ signer, version: "1.0.0", classes: ["Board"] });
    const app = { did, bundle: swbn.slice().buffer as ArrayBuffer };
    const host = fakeHost();
    const off = registerActorHost(new LocalActorHost({ url: URL_, key: KEY }, deps(host.fetch).deps));
    try {
      const made = (await routeActor(app, req("POST", "/actors/Board", { placement: "local" }), cloud()))!;
      expect(made.status).toBe(201);
      expect(await made.json()).toMatchObject({ id: "local-Board-k1", placement: "local", url: "https://appos.test/a/app/local-Board-k1" });
      const refused = (await routeActor(app, req("POST", "/actors/Nope", { placement: "local" }), cloud()))!;
      expect(refused.status).toBe(404);
      expect(await refused.json()).toEqual({ error: "no-class", message: "No actor Nope." });
      const call = (await routeActor(app, req("POST", "/actor/local-Board-k1/_rpc", { method: "identity" }), cloud()))!;
      expect(await call.json()).toEqual({ result: { user: "u1", roles: ["owner"] } });
    } finally {
      off();
    }
  });
});
