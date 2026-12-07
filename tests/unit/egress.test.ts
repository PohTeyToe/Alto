// The Gateway's rules for what app code may fetch (cloud/egress.ts): the host, then every address it resolves to.
import { describe, expect, it, vi } from "vitest";
import { checkEgress, dohResolver, isPrivateAddress, type Network, type Resolve } from "../../cloud/egress";
import { isPlatformHost } from "../../cloud/routing";
import { isPublicHost } from "../../src/lib/swbn/identity";

const check = (url: string, network: Network, addresses: string[] | Error = ["93.184.215.14"]) => {
  const resolve: Resolve = vi.fn(async () => {
    if (addresses instanceof Error) throw addresses;
    return addresses;
  });
  return { verdict: checkEgress(new URL(url), network, { resolve, isPublicHost, isPlatformHost }), resolve };
};

describe("egress: addresses", () => {
  it("blocks loopback, private, link-local and metadata, CGNAT and Tailscale, multicast and reserved IPv4", () => {
    for (const a of ["127.0.0.1", "127.8.9.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.10", "169.254.169.254", "169.254.0.1", "100.64.0.1", "100.100.100.100", "100.127.255.254", "0.0.0.0", "224.0.0.1", "255.255.255.255", "198.18.0.1", "192.0.2.5"]) {
      expect(isPrivateAddress(a), a).toBe(true);
    }
  });

  it("blocks IPv6 loopback, unique local (Tailscale), link-local, multicast, and IPv4 carried in IPv6", () => {
    for (const a of ["::1", "::", "fd7a:115c:a1e0::1", "fc00::5", "fe80::1", "ff02::1", "::ffff:127.0.0.1", "::ffff:10.0.0.1", "::ffff:a9fe:a9fe", "64:ff9b::10.0.0.1", "2002:0a00:0001::1", "2001:db8::1", "[::1]"]) {
      expect(isPrivateAddress(a), a).toBe(true);
    }
  });

  it("lets public addresses through, and treats anything that isn't an address as private", () => {
    for (const a of ["93.184.215.14", "1.1.1.1", "100.128.0.1", "172.32.0.1", "2606:4700:4700::1111", "::ffff:8.8.8.8", "64:ff9b::8.8.8.8"]) {
      expect(isPrivateAddress(a), a).toBe(false);
    }
    for (const a of ["", "example.com", "1.2.3", "999.1.1.1", "1::2::3", "fe80::1%eth0"]) expect(isPrivateAddress(a), a).toBe(true);
  });
});

describe("egress: checkEgress", () => {
  it("a listed host passes; others, plain http and other ports don't, and none reaches nothing", async () => {
    expect(await check("https://api.example.com/x", ["api.example.com"]).verdict).toEqual({ ok: true });
    expect(await check("https://other.example.com/", ["api.example.com"]).verdict).toMatchObject({ ok: false, status: 403, reason: "not-listed" });
    expect(await check("http://api.example.com/", ["api.example.com"]).verdict).toMatchObject({ ok: false, reason: "not-https" });
    expect(await check("https://api.example.com:8443/", ["api.example.com"]).verdict).toMatchObject({ ok: false, reason: "not-https" });
    expect(await check("https://api.example.com/", "none").verdict).toMatchObject({ ok: false, reason: "not-listed" });
  });

  it('"public" reaches any public host', async () => {
    expect(await check("https://mcp.example.org/mcp", "public").verdict).toEqual({ ok: true });
  });

  it("never IP literals, private names or appOS's own hosts, without asking DNS", async () => {
    for (const url of ["https://127.0.0.1/", "https://8.8.8.8/", "https://[::1]/", "https://localhost/", "https://router.lan/", "https://box.internal/", "https://x.apps.auiusercontent.com/", "https://appos.assistant-ui.workers.dev/"]) {
      const { verdict, resolve } = check(url, "public");
      expect(await verdict, url).toMatchObject({ ok: false, status: 403, reason: "platform" });
      expect(resolve).not.toHaveBeenCalled();
    }
  });

  it("a public name that resolves to a private address is refused (DNS rebinding, a redirect's target)", async () => {
    for (const addresses of [["127.0.0.1"], ["10.0.0.5"], ["169.254.169.254"], ["100.101.102.103"], ["93.184.215.14", "192.168.0.1"], ["fd7a:115c:a1e0::9"], ["::ffff:127.0.0.1"]]) {
      expect(await check("https://rebind.example.com/", "public", addresses).verdict, addresses.join()).toMatchObject({ ok: false, status: 403, reason: "private-address" });
    }
    // Listed hosts too: the list never makes a private address reachable.
    expect(await check("https://api.example.com/", ["api.example.com"], ["10.0.0.1"]).verdict).toMatchObject({ reason: "private-address" });
  });

  it("a name that resolves to nothing, or a lookup that fails, is refused", async () => {
    expect(await check("https://gone.example.com/", "public", []).verdict).toMatchObject({ ok: false, status: 502, reason: "unresolved" });
    expect(await check("https://gone.example.com/", "public", new Error("down")).verdict).toMatchObject({ ok: false, status: 502, reason: "unresolved" });
  });
});

describe("egress: dohResolver", () => {
  const answers = (a: object[], aaaa: object[], status = 0) =>
    vi.fn(async (input: RequestInfo | URL) => Response.json({ Status: status, Answer: String(input).includes("type=AAAA") ? aaaa : a }));

  it("asks for A and AAAA and keeps only addresses, CNAMEs followed by the resolver", async () => {
    const fetcher = answers([{ type: 5, data: "alias.example.net." }, { type: 1, data: "93.184.215.14" }], [{ type: 28, data: "2606:4700::1" }]);
    expect(await dohResolver(fetcher as unknown as typeof fetch)("www.example.com")).toEqual(["93.184.215.14", "2606:4700::1"]);
    expect(String(fetcher.mock.calls[0]![0])).toBe("https://cloudflare-dns.com/dns-query?name=www.example.com&type=A");
  });

  it("NXDOMAIN is no address; SERVFAIL and a failed request throw", async () => {
    expect(await dohResolver(answers([], [], 3) as unknown as typeof fetch)("gone.example.com")).toEqual([]);
    await expect(dohResolver(answers([], [], 2) as unknown as typeof fetch)("x.example.com")).rejects.toThrow();
    await expect(dohResolver((async () => new Response("", { status: 500 })) as unknown as typeof fetch)("x.example.com")).rejects.toThrow();
  });
});
