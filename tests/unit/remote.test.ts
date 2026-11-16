// Apps from a URL (decision 17): the URL rules, and the sandbox's proxy
// (sandbox/api.ts) with a fake upstream.
import { describe, expect, it } from "vitest";
import { fetchRemote, fetchRemoteManifest, manifestHref, overRemoteLimit, pickIcon } from "../../sandbox/api";
import { REMOTE_LIMITS, isAppContentType, normalizeAppUrl } from "../../src/lib/remote";
import { labelForId, labelForUrl } from "../../src/lib/swbn/identity";

const BASE = "https://notes.example.com/app/";
const DASH = "https://appos.assistant-ui.workers.dev";

type Call = { url: string; init?: RequestInit };

function upstream(routes: Record<string, () => Response>) {
  const calls: Call[] = [];
  const fetcher = async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    const r = routes[url];
    return r ? r() : new Response("nope", { status: 404 });
  };
  return { calls, fetcher };
}

async function at(base: string, query: Record<string, string>, headers: Record<string, string> = { "sec-fetch-site": "same-origin" }) {
  const label = await labelForUrl(base);
  const u = new URL(`https://${label}.apps.auiusercontent.com/__appos/remote`);
  for (const [k, v] of Object.entries(query)) u.searchParams.set(k, v);
  return new Request(u, { headers });
}

describe("app URLs", () => {
  it("normalize to https, a public host and a folder path", () => {
    expect(normalizeAppUrl("notes.example.com")).toBe("https://notes.example.com/");
    expect(normalizeAppUrl("https://Notes.Example.com/app")).toBe("https://notes.example.com/app/");
    expect(normalizeAppUrl("https://notes.example.com/app/index.html?x=1#y")).toBe("https://notes.example.com/app/");
    for (const bad of [
      "http://notes.example.com/",
      "https://notes.example.com:8443/",
      "https://user:pw@notes.example.com/",
      "https://127.0.0.1/",
      "https://localhost/",
      "https://router.lan/",
      "https://x.apps.auiusercontent.com/",
      "https://appos.assistant-ui.workers.dev/",
      "",
    ]) {
      expect(typeof normalizeAppUrl(bad), bad).toBe("object");
    }
    // Local test servers only when named.
    expect(normalizeAppUrl("http://127.0.0.1:10193/", ["http://127.0.0.1:10193"])).toBe("http://127.0.0.1:10193/");
  });

  it("get their own origin label, never a DID's", async () => {
    const a = await labelForUrl(BASE);
    expect(a).toMatch(/^[a-z2-7]{52}$/);
    expect(a).not.toBe(await labelForUrl("https://notes.example.com/other/"));
    expect(a).not.toBe(await labelForId("did:web:notes.example.com:app"));
  });
});

describe("the proxy", () => {
  it("serves its app's server, inert, with no cookies or credentials", async () => {
    const { calls, fetcher } = upstream({
      "https://notes.example.com/app/main.js": () =>
        new Response("console.log(1)", { headers: { "content-type": "text/javascript", "set-cookie": "s=1" } }),
    });
    const res = await fetchRemote(await at(BASE, { base: BASE, url: `${BASE}main.js` }, { "sec-fetch-site": "same-origin" }), fetcher);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("console.log(1)");
    expect(res.headers.get("x-appos-status")).toBe("200");
    expect(res.headers.get("x-appos-type")).toBe("text/javascript");
    expect(res.headers.get("content-type")).toBe("application/octet-stream");
    expect(res.headers.get("content-security-policy")).toContain("sandbox");
    expect(res.headers.get("set-cookie")).toBeNull();
    expect(calls).toHaveLength(1);
    expect(Object.keys((calls[0].init?.headers ?? {}) as Record<string, string>)).toEqual(["accept"]);
    expect(calls[0].init?.redirect).toBe("manual");
  });

  it("fetches only from the app's own server, only for the app's own origin", async () => {
    const { calls, fetcher } = upstream({});
    // Another server.
    expect((await fetchRemote(await at(BASE, { base: BASE, url: "https://evil.example.com/x" }), fetcher)).status).toBe(403);
    // An origin that isn't this app's (the label is another URL's hash).
    const other = await at("https://other.example.com/", { base: BASE, url: `${BASE}x` });
    expect((await fetchRemote(other, fetcher)).status).toBe(403);
    // Cross-site callers.
    expect((await fetchRemote(await at(BASE, { base: BASE, url: `${BASE}x` }, { "sec-fetch-site": "cross-site" }), fetcher)).status).toBe(403);
    expect((await fetchRemote(await at(BASE, { base: BASE, url: `${BASE}x` }, { origin: DASH, "sec-fetch-site": "cross-site" }), fetcher)).status).toBe(403);
    // No fetch metadata at all (not a browser): refused.
    expect((await fetchRemote(await at(BASE, { base: BASE, url: `${BASE}x` }, {}), fetcher)).status).toBe(403);
    // A base that isn't normalized, or isn't allowed.
    expect((await fetchRemote(await at(BASE, { base: "https://notes.example.com/app", url: `${BASE}x` }), fetcher)).status).toBe(400);
    expect((await fetchRemote(await at("https://127.0.0.1/", { base: "https://127.0.0.1/", url: "https://127.0.0.1/x" }), fetcher)).status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  it("follows redirects on the app's server only", async () => {
    const { fetcher } = upstream({
      [`${BASE}old`]: () => new Response(null, { status: 302, headers: { location: "/app/new" } }),
      [`${BASE}new`]: () => new Response("here", { headers: { "content-type": "text/css" } }),
      [`${BASE}away`]: () => new Response(null, { status: 302, headers: { location: "https://evil.example.com/" } }),
    });
    const ok = await fetchRemote(await at(BASE, { base: BASE, url: `${BASE}old` }), fetcher);
    expect(await ok.text()).toBe("here");
    expect((await fetchRemote(await at(BASE, { base: BASE, url: `${BASE}away` }), fetcher)).status).toBe(502);
  });

  it("caps response sizes", async () => {
    const { fetcher } = upstream({
      [`${BASE}big`]: () => new Response("x", { headers: { "content-type": "application/wasm", "content-length": String(30 * 1024 * 1024) } }),
    });
    expect((await fetchRemote(await at(BASE, { base: BASE, url: `${BASE}big` }), fetcher)).status).toBe(413);
  });

  it("caps files at 10 MB", async () => {
    const big = new Uint8Array(REMOTE_LIMITS.maxBytes + 1);
    const ok = new Uint8Array(REMOTE_LIMITS.maxBytes);
    const { fetcher } = upstream({
      [`${BASE}big.wasm`]: () => new Response(big, { headers: { "content-type": "application/wasm" } }),
      [`${BASE}ok.wasm`]: () => new Response(ok, { headers: { "content-type": "application/wasm" } }),
    });
    expect(REMOTE_LIMITS.maxBytes).toBe(10 * 1024 * 1024);
    expect((await fetchRemote(await at(BASE, { base: BASE, url: `${BASE}big.wasm` }), fetcher)).status).toBe(413);
    expect((await fetchRemote(await at(BASE, { base: BASE, url: `${BASE}ok.wasm` }), fetcher)).status).toBe(200);
  });

  it("serves only web app file types", async () => {
    for (const ok of [
      "text/html; charset=utf-8",
      "text/javascript",
      "application/javascript",
      "text/css",
      "application/json",
      "application/manifest+json",
      "application/ld+json",
      "application/wasm",
      "image/png",
      "image/svg+xml",
      "font/woff2",
      "application/font-woff",
    ]) {
      expect(isAppContentType(ok), ok).toBe(true);
    }
    for (const bad of ["", "application/octet-stream", "application/zip", "video/mp4", "audio/mpeg", "text/plain", "application/pdf", "text/html-ish"]) {
      expect(isAppContentType(bad), bad).toBe(false);
    }
    let cancelled = false;
    const { fetcher } = upstream({
      [`${BASE}movie.mp4`]: () =>
        new Response(
          new ReadableStream({
            cancel: () => void (cancelled = true),
          }),
          { headers: { "content-type": "video/mp4" } },
        ),
      [`${BASE}nothing`]: () => new Response(null, { status: 200 }),
      [`${BASE}gone`]: () => new Response("not found", { status: 404, headers: { "content-type": "text/plain" } }),
    });
    const refused = await fetchRemote(await at(BASE, { base: BASE, url: `${BASE}movie.mp4` }), fetcher);
    expect(refused.status).toBe(415);
    expect(cancelled).toBe(true);
    expect((await fetchRemote(await at(BASE, { base: BASE, url: `${BASE}nothing` }), fetcher)).status).toBe(415);
    // An error of another type: its status, no body.
    const gone = await fetchRemote(await at(BASE, { base: BASE, url: `${BASE}gone` }), fetcher);
    expect(gone.status).toBe(200);
    expect(gone.headers.get("x-appos-status")).toBe("404");
    expect(gone.headers.get("x-appos-type")).toBe("text/plain");
    expect(await gone.text()).toBe("");
  });
});

describe("the rate limits", () => {
  /** A fake Rate Limiting binding: `limit` requests per key. */
  function limiter(limit: number) {
    const counts = new Map<string, number>();
    return {
      keys: counts,
      async limit({ key }: { key: string }) {
        const n = (counts.get(key) ?? 0) + 1;
        counts.set(key, n);
        return { success: n <= limit };
      },
    };
  }
  const js = () => new Response("1", { headers: { "content-type": "text/javascript" } });

  it("count each client IP per app host, and each app host", async () => {
    const perClient = limiter(2);
    const perHost = limiter(3);
    const { calls, fetcher } = upstream({ [`${BASE}a.js`]: js });
    const get = async (ip: string) =>
      fetchRemote(await at(BASE, { base: BASE, url: `${BASE}a.js` }, { "sec-fetch-site": "same-origin", "cf-connecting-ip": ip }), fetcher, [], {
        perClient,
        perHost,
      });
    expect((await get("198.51.100.1")).status).toBe(200);
    expect((await get("198.51.100.1")).status).toBe(200);
    const over = await get("198.51.100.1");
    expect(over.status).toBe(429);
    expect(over.headers.get("retry-after")).toBe("60");
    // Another client has its own budget, until the host's runs out.
    expect((await get("198.51.100.2")).status).toBe(200);
    expect((await get("198.51.100.2")).status).toBe(429);
    expect([...perClient.keys.keys()]).toEqual(["198.51.100.1 notes.example.com", "198.51.100.2 notes.example.com"]);
    expect([...perHost.keys.keys()]).toEqual(["notes.example.com"]);
    // Nothing over a budget reaches the server.
    expect(calls).toHaveLength(3);
  });

  it("are checked by overRemoteLimit, and a broken limiter doesn't block apps", async () => {
    const req = new Request("https://x/", { headers: { "cf-connecting-ip": "203.0.113.9" } });
    expect(await overRemoteLimit(req, BASE)).toBeUndefined();
    const broken = { limit: async () => Promise.reject(new Error("down")) };
    expect(await overRemoteLimit(req, BASE, { perClient: broken, perHost: broken })).toBeUndefined();
    expect((await overRemoteLimit(req, BASE, { perHost: limiter(0) }))?.status).toBe(429);
    // Refused requests aren't counted: no limiter call before the checks pass.
    const perClient = limiter(10);
    const { fetcher } = upstream({});
    await fetchRemote(await at(BASE, { base: BASE, url: "https://evil.example.com/x" }), fetcher, [], { perClient });
    expect(perClient.keys.size).toBe(0);
  });

  it("apply to the manifest endpoint too", async () => {
    const { calls, fetcher } = upstream({});
    const label = await labelForUrl(BASE);
    const req = new Request(`https://${label}.apps.auiusercontent.com/__appos/remote-manifest?base=${encodeURIComponent(BASE)}`, {
      headers: { origin: DASH },
    });
    const res = await fetchRemoteManifest(req, fetcher, [], [DASH], { perHost: limiter(0) });
    expect(res.status).toBe(429);
    expect(res.headers.get("access-control-allow-origin")).toBe(DASH);
    expect(calls).toHaveLength(0);
  });

  it("are the documented budgets", () => {
    expect(REMOTE_LIMITS.perClientPerMinute).toBe(120);
    expect(REMOTE_LIMITS.perHostPerMinute).toBe(600);
  });
});

describe("the manifest", () => {
  it("is read for dashboards: name, start path and an icon as a data: URL", async () => {
    const { fetcher } = upstream({
      [BASE]: () => new Response(`<html><head><link rel="manifest" href="app.webmanifest"></head></html>`, { headers: { "content-type": "text/html" } }),
      [`${BASE}app.webmanifest`]: () =>
        Response.json({
          name: "Notes",
          start_url: "./?from=pwa",
          icons: [
            { src: "i-48.png", sizes: "48x48" },
            { src: "i-192.png", sizes: "192x192" },
            { src: "mask.png", sizes: "512x512", purpose: "maskable" },
          ],
        }),
      [`${BASE}i-192.png`]: () => new Response(new Uint8Array([137, 80, 78, 71]), { headers: { "content-type": "image/png" } }),
    });
    const req = await at(BASE, { base: BASE }, { origin: DASH });
    const res = await fetchRemoteManifest(new Request(req.url.replace("/remote?", "/remote-manifest?"), req), fetcher);
    expect(res.headers.get("access-control-allow-origin")).toBe(DASH);
    expect(await res.json()).toEqual({ name: "Notes", start: "/app/?from=pwa", icon: "data:image/png;base64,iVBORw==" });
  });

  it("is required, and only dashboards may ask", async () => {
    const { fetcher } = upstream({ [BASE]: () => new Response("<html></html>", { headers: { "content-type": "text/html" } }) });
    const req = await at(BASE, { base: BASE }, { origin: DASH });
    const res = await fetchRemoteManifest(req, fetcher);
    expect(res.status).toBe(422);
    expect(((await res.json()) as { error: string }).error).toMatch(/no web app manifest/);
    expect((await fetchRemoteManifest(await at(BASE, { base: BASE }, { origin: "https://evil.example" }), fetcher)).status).toBe(403);
  });

  it("finds manifest links and picks icons", () => {
    expect(manifestHref(`<link href="/m.json" rel="manifest">`)).toBe("/m.json");
    expect(manifestHref(`<link rel="icon" href="/i.png"><link rel='manifest' href='m.webmanifest?a=1&amp;b=2'>`)).toBe("m.webmanifest?a=1&b=2");
    expect(manifestHref(`<link rel="stylesheet" href="x.css">`)).toBeUndefined();
    expect(pickIcon([{ src: "a.svg", sizes: "any" }, { src: "b.png", sizes: "512x512" }])).toBe("a.svg");
    expect(pickIcon([{ src: "huge.png", sizes: "1024x1024" }, { src: "b.png", sizes: "256x256" }])).toBe("b.png");
    expect(pickIcon("nope")).toBeUndefined();
  });
});
