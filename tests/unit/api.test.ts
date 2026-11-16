import { describe, expect, it } from "vitest";
import { fetchDidDocument, handleApi, resolveDns } from "../../sandbox/api";

type Call = { url: string; init?: RequestInit };

function fetcher(answer: (url: string) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const fn = async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return answer(url);
  };
  return { fn, calls };
}

const req = (q: string) => new URL(`https://key--x.apps.auiusercontent.com/__appos/did?${q}`);
const WEB = (did: string) => `id=${encodeURIComponent(did)}`;

describe("/__appos/did", () => {
  it("fetches did:web documents with manual redirects", async () => {
    const { fn, calls } = fetcher(() => Response.json({ id: "did:web:example.com" }));
    const res = await fetchDidDocument(req(WEB("did:web:example.com")), fn);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: "did:web:example.com" });
    expect(res.headers.get("cache-control")).toBe("public, max-age=60");
    expect(calls[0].url).toBe("https://example.com/.well-known/did.json");
    await fetchDidDocument(req(WEB("did:web:example.com:apps:todo")), fn);
    expect(calls[1].url).toBe("https://example.com/apps/todo/did.json");
    await fetchDidDocument(req(WEB("did:web:example.com%3A8443")), fn);
    expect(calls[2].url).toBe("https://example.com:8443/.well-known/did.json");
    await fetchDidDocument(req(WEB("did:plc:ewvi7nxzyoun6zhxrhs64oiz")), fn);
    expect(calls[3].url).toBe("https://plc.directory/did:plc:ewvi7nxzyoun6zhxrhs64oiz");
    expect(calls[0].init?.redirect).toBe("manual");
    expect(calls[0].init?.signal).toBeInstanceOf(AbortSignal);
  });

  it("refuses unsupported DIDs without fetching", async () => {
    const { fn, calls } = fetcher(() => Response.json({}));
    for (const d of ["", "did:web:localhost", "did:web:1.2.3.4", "did:web:a.com%2F@evil.com", "did:web:evil.com#x", "did:key:z6MkiTBz1ymuepAQ4HEHYSF1H8quG5GLVVQR3djdX3mDooWp", "example.com", "did:web:a.com:..:x"]) {
      expect((await fetchDidDocument(req(WEB(d)), fn)).status, d).toBe(400);
    }
    expect(calls).toHaveLength(0);
  });

  it("follows same-host https redirects only", async () => {
    const same = fetcher((url) =>
      url.endsWith("/did.json")
        ? new Response(null, { status: 301, headers: { location: "/.well-known/did-v2.json" } })
        : Response.json({ ok: 1 }),
    );
    expect((await fetchDidDocument(req(WEB("did:web:example.com")), same.fn)).status).toBe(200);
    expect(same.calls[1].url).toBe("https://example.com/.well-known/did-v2.json");

    for (const location of ["https://evil.com/x.json", "http://example.com/.well-known/did.json", "https://example.com:444/x"]) {
      const other = fetcher(() => new Response(null, { status: 302, headers: { location } }));
      const res = await fetchDidDocument(req(WEB("did:web:example.com")), other.fn);
      expect(res.status, location).toBe(502);
      expect(other.calls).toHaveLength(1);
    }

    const loop = fetcher(() => new Response(null, { status: 302, headers: { location: "/again" } }));
    expect((await fetchDidDocument(req(WEB("did:web:example.com")), loop.fn)).status).toBe(502);
    expect(loop.calls.length).toBe(4);
  });

  it("caps the body at 64 KB and requires JSON", async () => {
    const big = fetcher(() => new Response("x".repeat(70 * 1024)));
    expect((await fetchDidDocument(req(WEB("did:web:example.com")), big.fn)).status).toBe(502);
    const declared = fetcher(() => new Response("{}", { headers: { "content-length": "999999" } }));
    expect((await fetchDidDocument(req(WEB("did:web:example.com")), declared.fn)).status).toBe(502);
    const notJson = fetcher(() => new Response("<html>"));
    expect((await fetchDidDocument(req(WEB("did:web:example.com")), notJson.fn)).status).toBe(502);
  });

  it("says 404 for a missing file and 502 when the publisher fails", async () => {
    expect((await fetchDidDocument(req(WEB("did:web:example.com")), fetcher(() => new Response("", { status: 404 })).fn)).status).toBe(404);
    expect((await fetchDidDocument(req(WEB("did:web:example.com")), fetcher(() => new Response("", { status: 500 })).fn)).status).toBe(502);
    const throws = async () => {
      throw new TypeError("network");
    };
    expect((await fetchDidDocument(req(WEB("did:web:example.com")), throws)).status).toBe(502);
  });
});

describe("/__appos/dns", () => {
  it("only resolves _appos TXT names", async () => {
    const { fn, calls } = fetcher(() => Response.json({ Status: 0, AD: true }));
    const url = (q: string) => new URL(`https://key--x.localhost/__appos/dns?${q}`);
    expect((await resolveDns(url("name=_appos.example.com&type=TXT"), fn)).status).toBe(200);
    expect(calls[0].url).toBe("https://cloudflare-dns.com/dns-query?name=_appos.example.com&type=TXT&do=1");
    expect((await resolveDns(url("name=example.com&type=TXT"), fn)).status).toBe(400);
    expect((await resolveDns(url("name=_appos.example.com&type=A"), fn)).status).toBe(400);
    expect(calls).toHaveLength(1);
  });
});

describe("handleApi", () => {
  it("answers only its paths and GET", () => {
    expect(handleApi(new Request("https://x.localhost/__appos/boot.html"))).toBeUndefined();
    expect(handleApi(new Request("https://x.localhost/__appos/dns", { method: "POST" }))).toBeUndefined();
    expect(handleApi(new Request("https://x.localhost/__appos/did?id=x"))).toBeInstanceOf(Promise);
  });
});
