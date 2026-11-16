import { describe, expect, it } from "vitest";
import { BundleBuilder } from "wbn";
import { fetchUpdate, handleApi } from "../../sandbox/api";
import { readManifest } from "../../src/lib/swbn/manifest";
import {
  BUNDLE_MAX_BYTES,
  MANIFEST_MAX_BYTES,
  UpdateError,
  checkUpdateUrl,
  compareVersionStrings,
  devUpdateOrigins,
  parseUpdateManifest,
  pickUpdate,
} from "../../src/lib/swbn/updates";

const BASE = "https://example.com/apps/todo/updates.json";

describe("update manifests", () => {
  it("parses versions and resolves relative src against the updates.json URL", () => {
    const entries = parseUpdateManifest(
      {
        versions: [
          { version: "1.1.0", src: "todo-1.1.0.swbn" },
          { version: "1.0.0", src: "../old/todo-1.0.0.swbn" },
          { version: "2.0", src: "https://cdn.example.org/todo-2.swbn", extra: true },
        ],
        future: "ignored",
      },
      BASE,
    );
    expect(entries).toEqual([
      { version: "1.1.0", src: "https://example.com/apps/todo/todo-1.1.0.swbn" },
      { version: "1.0.0", src: "https://example.com/apps/old/todo-1.0.0.swbn" },
      { version: "2.0", src: "https://cdn.example.org/todo-2.swbn" },
    ]);
  });

  it("skips entries with bad versions or URLs", () => {
    const entries = parseUpdateManifest(
      {
        versions: [
          null,
          "1.0.0",
          { version: 2, src: "a.swbn" },
          { version: "1.0.0-beta", src: "a.swbn" },
          { version: "01.0", src: "a.swbn" },
          { version: "1.2.3.4.5", src: "a.swbn" },
          { version: "1.2", src: 5 },
          { version: "1.3", src: "http://example.com/a.swbn" },
          { version: "1.4", src: "https://localhost/a.swbn" },
          { version: "1.5", src: "https://192.168.1.2/a.swbn" },
          { version: "1.6", src: "https://example.com:8443/a.swbn" },
          { version: "1.7", src: "https://user:pw@example.com/a.swbn" },
          { version: "1.8", src: "https://printer.local/a.swbn" },
          { version: "1.9", src: "data:application/octet-stream,xx" },
          { version: "1.10", src: "ok.swbn#frag" },
        ],
      },
      BASE,
    );
    expect(entries).toEqual([{ version: "1.10", src: "https://example.com/apps/todo/ok.swbn" }]);
  });

  it("refuses anything that is not { versions: [...] }", () => {
    for (const bad of [null, [], "x", 1, {}, { versions: {} }, { versions: "1.0" }]) {
      expect(() => parseUpdateManifest(bad, BASE), JSON.stringify(bad)).toThrow(UpdateError);
    }
    expect(() => parseUpdateManifest({ versions: new Array(1001).fill({}) }, BASE)).toThrow(/over 1000/);
  });
});

describe("version comparison", () => {
  it("compares numerically, part by part; missing parts are 0", () => {
    expect(compareVersionStrings("1.10.0", "1.9.9")).toBe(1);
    expect(compareVersionStrings("1.0", "1.0.0")).toBe(0);
    expect(compareVersionStrings("1.0.0.1", "1.0.0")).toBe(1);
    expect(compareVersionStrings("0.9", "1")).toBe(-1);
    expect(compareVersionStrings("2", "10")).toBe(-1);
  });

  it("picks the highest version above the installed one", () => {
    const e = (version: string) => ({ version, src: `https://example.com/${version}.swbn` });
    const list = [e("1.0.0"), e("1.2.0"), e("1.10.0"), e("1.1.0")];
    expect(pickUpdate(list, "1.0.0")?.version).toBe("1.10.0");
    expect(pickUpdate(list, "1.10.0")).toBeUndefined();
    expect(pickUpdate(list, "2.0")).toBeUndefined();
    expect(pickUpdate(list, undefined)?.version).toBe("1.10.0");
    expect(pickUpdate([e("1.0.0")], "1.0")).toBeUndefined();
    expect(pickUpdate([], "1.0")).toBeUndefined();
  });
});

describe("update URLs", () => {
  it("allows public https URLs only", () => {
    expect(checkUpdateUrl("https://example.com/u.json")).toBeInstanceOf(URL);
    expect(String(checkUpdateUrl("https://Example.COM/a/u.json?x=1#y"))).toBe("https://example.com/a/u.json?x=1");
    for (const bad of [
      undefined,
      "",
      "not a url",
      "http://example.com/u.json",
      "ftp://example.com/u.json",
      "https://localhost/u.json",
      "https://foo.localhost/u.json",
      "https://127.0.0.1/u.json",
      "https://10.0.0.1/u.json",
      "https://[::1]/u.json",
      "https://0x7f000001/u.json",
      "https://2130706433/u.json",
      "https://example.com:444/u.json",
      "https://a:b@example.com/u.json",
      "https://nas.local/u.json",
      "https://router.lan/u.json",
      "https://x.internal/u.json",
      "https://intranet/u.json",
      `https://example.com/${"a".repeat(2050)}`,
    ]) {
      expect(typeof checkUpdateUrl(bad), String(bad)).toBe("string");
    }
  });
});

describe("local dev feeds (VITE_APPOS_DEV_UPDATE_ORIGINS)", () => {
  const TAILNET = "https://mac-mini.taile68139.ts.net:10061";
  it("defaults to the Mac mini's docs feed and reads a comma list of origins", () => {
    expect(devUpdateOrigins(undefined)).toEqual([TAILNET, "http://127.0.0.1:10061"]);
    expect(devUpdateOrigins("")).toEqual([]);
    expect(devUpdateOrigins(" http://127.0.0.1:9000/x , nonsense, ftp://a.b ")).toEqual(["http://127.0.0.1:9000"]);
  });
  it("lets only those exact origins through, any port or scheme", () => {
    const dev = devUpdateOrigins(undefined);
    expect(String(checkUpdateUrl(`${TAILNET}/updates.json`, dev))).toBe(`${TAILNET}/updates.json`);
    expect(String(checkUpdateUrl("http://127.0.0.1:10061/docs-1.swbn", dev))).toBe("http://127.0.0.1:10061/docs-1.swbn");
    expect(typeof checkUpdateUrl(`${TAILNET}/updates.json`)).toBe("string");
    for (const bad of ["http://127.0.0.1:10062/u.json", "https://mac-mini.taile68139.ts.net:10062/u.json", "http://user:pw@127.0.0.1:10061/u.json"]) {
      expect(typeof checkUpdateUrl(bad, dev), bad).toBe("string");
    }
    expect(parseUpdateManifest({ versions: [{ version: "1.0.0.2", src: "docs-1.0.0.2.swbn" }] }, `${TAILNET}/updates.json`, dev)).toEqual([
      { version: "1.0.0.2", src: `${TAILNET}/docs-1.0.0.2.swbn` },
    ]);
    expect(parseUpdateManifest({ versions: [{ version: "1.0.0.2", src: "docs-1.0.0.2.swbn" }] }, `${TAILNET}/updates.json`)).toEqual([]);
  });
});

describe("the signed manifest's appos.update", () => {
  it("is read with the DID and version", () => {
    const b = new BundleBuilder("b2");
    b.addExchange("/", 200, { "content-type": "text/html" }, '<link rel="manifest" href="/m.json">');
    b.addExchange(
      "/m.json",
      200,
      { "content-type": "application/json" },
      JSON.stringify({ version: "1.0.0", appos: { did: "did:web:example.com", update: BASE } }),
    );
    b.setPrimaryURL("/");
    expect(readManifest(b.createBundle())).toEqual({ did: "did:web:example.com", version: "1.0.0", update: BASE });
  });
});

describe("/__appos/fetch-update", () => {
  const DASH = "http://localhost:10031";
  const allowed = [DASH];
  type Call = { url: string; init?: RequestInit };

  function fetcher(answer: (url: string) => Response | Promise<Response>) {
    const calls: Call[] = [];
    const fn = async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      return answer(url);
    };
    return { fn, calls };
  }
  const request = (q: Record<string, string>, origin = DASH) =>
    new Request(`https://abc.apps.auiusercontent.com/__appos/fetch-update?${new URLSearchParams(q)}`, {
      headers: origin ? { origin } : {},
    });

  it("fetches a manifest for an allowed dashboard: no redirects, timeout, CORS, inert headers", async () => {
    const { fn, calls } = fetcher(() => Response.json({ versions: [] }));
    const res = await fetchUpdate(request({ type: "manifest", url: BASE }), fn, allowed);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ versions: [] });
    expect(calls[0].url).toBe(BASE);
    expect(calls[0].init?.redirect).toBe("manual");
    expect(calls[0].init?.signal).toBeInstanceOf(AbortSignal);
    expect(res.headers.get("access-control-allow-origin")).toBe(DASH);
    expect(res.headers.get("vary")).toBe("Origin");
    expect(res.headers.get("content-type")).toBe("application/json");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("content-disposition")).toBe("attachment");
    expect(res.headers.get("content-security-policy")).toMatch(/sandbox/);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("passes bundles through as octet-stream, whatever the host says", async () => {
    const bytes = new Uint8Array([1, 2, 3, 4]);
    const { fn } = fetcher(() => new Response(bytes, { headers: { "content-type": "text/html" } }));
    const res = await fetchUpdate(request({ type: "bundle", url: "https://example.com/a.swbn" }), fn, allowed);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/octet-stream");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(bytes);
  });

  it("answers only allowed dashboard origins (not apps on the origin itself)", async () => {
    const { fn, calls } = fetcher(() => Response.json({}));
    for (const origin of ["", "https://evil.example", "https://abc.apps.auiusercontent.com", "null"]) {
      const res = await fetchUpdate(request({ type: "manifest", url: BASE }, origin), fn, allowed);
      expect(res.status, String(origin)).toBe(403);
      expect(res.headers.get("access-control-allow-origin")).toBeNull();
    }
    expect(calls).toHaveLength(0);
  });

  it("fetches a dev feed only when handed its origin (the local sandbox server)", async () => {
    const url = "http://127.0.0.1:10061/updates.json";
    const { fn, calls } = fetcher(() => Response.json({ versions: [] }));
    expect((await fetchUpdate(request({ type: "manifest", url }), fn, allowed)).status).toBe(400);
    expect(calls).toHaveLength(0);
    expect((await fetchUpdate(request({ type: "manifest", url }), fn, allowed, ["http://127.0.0.1:10061"])).status).toBe(200);
    expect(calls[0].url).toBe(url);
  });

  it("refuses bad types and non-public or non-https URLs without fetching", async () => {
    const { fn, calls } = fetcher(() => Response.json({}));
    expect((await fetchUpdate(request({ type: "other", url: BASE }), fn, allowed)).status).toBe(400);
    expect((await fetchUpdate(request({ url: BASE }), fn, allowed)).status).toBe(400);
    for (const url of [
      "http://example.com/u.json",
      "https://localhost/u.json",
      "https://127.0.0.1/u.json",
      "https://[::1]/u.json",
      "https://169.254.169.254/latest/meta-data",
      "https://example.com:8080/u.json",
      "https://metadata.internal/u.json",
      "file:///etc/passwd",
    ]) {
      const res = await fetchUpdate(request({ type: "manifest", url }), fn, allowed);
      expect(res.status, url).toBe(400);
      expect(res.headers.get("access-control-allow-origin")).toBe(DASH);
    }
    expect(calls).toHaveLength(0);
  });

  it("refuses every redirect", async () => {
    for (const status of [301, 302, 303, 307, 308]) {
      const { fn } = fetcher(() => new Response(null, { status, headers: { location: "https://example.com/x" } }));
      const res = await fetchUpdate(request({ type: "manifest", url: BASE }), fn, allowed);
      expect(res.status, String(status)).toBe(502);
      expect((await res.json()).error).toMatch(/redirect/);
    }
    // A fetch that follows nothing and throws on a redirect.
    const thrown = async () => {
      throw new TypeError("redirect");
    };
    expect((await fetchUpdate(request({ type: "manifest", url: BASE }), thrown, allowed)).status).toBe(502);
  });

  it("caps sizes: 256 KB for manifests, 32 MB for bundles, declared or streamed", async () => {
    const big = (n: number, declare: boolean) =>
      new Response(new Uint8Array(n), declare ? { headers: { "content-length": String(n) } } : {});
    const res = (type: string, r: () => Response) =>
      fetchUpdate(request({ type, url: "https://example.com/x" }), fetcher(r).fn, allowed);
    expect((await res("manifest", () => big(MANIFEST_MAX_BYTES + 1, true))).status).toBe(413);
    // A body with no Content-Length, cut off while streaming.
    const stream = new ReadableStream({
      pull(c) {
        c.enqueue(new Uint8Array(64 * 1024));
      },
    });
    expect((await res("manifest", () => new Response(stream))).status).toBe(413);
    expect((await res("bundle", () => big(BUNDLE_MAX_BYTES + 1, true))).status).toBe(413);
    expect((await res("bundle", () => big(BUNDLE_MAX_BYTES + 1, false))).status).toBe(413);
    expect((await res("bundle", () => big(1024 * 1024, false))).status).toBe(200);
  });

  it("reports missing files, errors, timeouts and non-JSON manifests", async () => {
    const res = (r: () => Response | Promise<Response>, type = "manifest") =>
      fetchUpdate(request({ type, url: BASE }), fetcher(r).fn, allowed);
    expect((await res(() => new Response("no", { status: 404 }))).status).toBe(404);
    expect((await res(() => new Response("no", { status: 500 }))).status).toBe(502);
    expect((await res(() => new Response("<html>"))).status).toBe(502);
    const aborted = async () => {
      throw new DOMException("timed out", "TimeoutError");
    };
    expect((await fetchUpdate(request({ type: "manifest", url: BASE }), aborted, allowed)).status).toBe(502);
    // The body stalls and errors (as the timeout signal does mid-body).
    const broken = new ReadableStream({
      pull(c) {
        c.error(new DOMException("timed out", "TimeoutError"));
      },
    });
    expect((await res(() => new Response(broken), "bundle")).status).toBe(504);
  });

  it("is routed by handleApi for GET only", async () => {
    const get = new Request(`https://abc.apps.auiusercontent.com/__appos/fetch-update?type=manifest&url=x`, {
      headers: { origin: "https://evil.example" },
    });
    expect((await handleApi(get))?.status).toBe(403);
    const post = new Request(get.url, { method: "POST" });
    expect(handleApi(post)).toBeUndefined();
  });
});

describe("the sandbox's update check (verifyBundle newerThan)", () => {
  it("accepts only a version above the installed one, and never below the highest", async () => {
    const { verifyBundle } = await import("../../src/lib/swbn/verify");
    const { signBundle, webCryptoSigner } = await import("../../src/lib/swbn/integrity");
    const { didKeyFor, labelForId } = await import("../../src/lib/swbn/identity");
    const pair = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"])) as CryptoKeyPair;
    const raw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
    const signer = webCryptoSigner(pair.privateKey, raw);
    const did = didKeyFor(raw);
    const label = await labelForId(did);
    const app = async (version: string) => {
      const b = new BundleBuilder("b2");
      b.addExchange("/", 200, { "content-type": "text/html" }, '<link rel="manifest" href="/m.json">');
      b.addExchange("/m.json", 200, { "content-type": "application/json" }, JSON.stringify({ version }));
      b.setPrimaryURL("/");
      return signBundle(b.createBundle(), did, [signer]);
    };
    expect((await verifyBundle(await app("1.1.0"), label, { newerThan: "1.0.0" })).version).toBe("1.1.0");
    await expect(verifyBundle(await app("1.0.0"), label, { newerThan: "1.0.0" })).rejects.toMatchObject({ code: "not-newer" });
    await expect(verifyBundle(await app("0.9"), label, { newerThan: "1.0.0" })).rejects.toMatchObject({ code: "not-newer" });
    await expect(verifyBundle(await app("1.1.0"), label, { newerThan: "1.0.0", highest: "1.5" })).rejects.toMatchObject({
      code: "rollback",
    });
    // Without newerThan (a plain install), the same version may be installed again.
    expect((await verifyBundle(await app("1.0.0"), label, { highest: "1.0.0" })).version).toBe("1.0.0");
  });
});
