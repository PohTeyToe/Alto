// Mint's rules (cloud/mint-core.ts): a build restamped as the app's, signed with the app's key, verified as the sandbox
// verifies it against the DID document Mint serves; its public paths; and when a promotion is a rollback.
import { describe, expect, it } from "vitest";
import { didDocument, mintUrls, parseMintPath, promotionKind, restamp, type Deployment, type Promotion } from "../../cloud/mint-core";
import { packFiles } from "../../src/lib/pack";
import { signBundle, webCryptoSigner } from "../../src/lib/swbn/integrity";
import { readBundleFile, readManifest } from "../../src/lib/swbn/manifest";
import { verifyBundle } from "../../src/lib/swbn/verify";
import { labelForId } from "../../src/lib/swbn/identity";

const ORIGIN = "https://appos.assistant-ui.workers.dev";

function app(manifest: Record<string, unknown> | null, extra: Record<string, string> = {}) {
  return packFiles([
    { path: "/index.html", body: `<!doctype html><link rel="manifest" href="/manifest.json"><p>hi</p>` },
    ...(manifest ? [{ path: "/manifest.json", body: JSON.stringify(manifest) }] : []),
    ...Object.entries(extra).map(([path, body]) => ({ path, body })),
  ]);
}

describe("restamp", () => {
  const urls = mintUrls(ORIGIN, "acme", "todo");

  it("sets the app's DID, build and feed, keeps the version and every other file", () => {
    const wbn = app({ name: "Todo", version: "1.2.0", appos: { did: "did:key:z6Mkold", build: 99, channels: { beta: "https://x.example/b.json" }, home: true } }, { "/app.js": "console.log(1)" });
    const out = restamp(wbn, { did: urls.did, build: 3, feed: urls.feed });
    expect(out).toMatchObject({ name: "Todo", version: "1.2.0", replacedDid: "did:key:z6Mkold" });
    const m = readManifest(out.wbn);
    expect(m).toMatchObject({ did: urls.did, build: 3, update: urls.feed, home: true, version: "1.2.0" });
    expect(m.channels).toBeUndefined();
    expect(new TextDecoder().decode(readBundleFile(out.wbn, "/app.js"))).toBe("console.log(1)");
  });

  it("gives a version when the manifest has none", () => {
    expect(restamp(app({ name: "Todo" }), { did: urls.did, build: 7, feed: urls.feed }).version).toBe("0.0.7");
  });

  it("refuses a bundle without a manifest or a name, and bytes that aren't a bundle", () => {
    expect(() => restamp(app(null), { did: urls.did, build: 1, feed: urls.feed })).toThrow(/no app manifest/);
    expect(() => restamp(app({ version: "1" }), { did: urls.did, build: 1, feed: urls.feed })).toThrow(/needs a name/);
    expect(() => restamp(new TextEncoder().encode("nope"), { did: urls.did, build: 1, feed: urls.feed })).toThrow(/isn't a Web Bundle/);
  });

  it("signed with the app's key, it verifies against the DID document Mint serves, on the DID's own origin", async () => {
    const pair = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"])) as CryptoKeyPair;
    const raw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
    const { wbn } = restamp(app({ name: "Todo" }), { did: urls.did, build: 1, feed: urls.feed });
    const signed = await signBundle(wbn, urls.did, [webCryptoSigner(pair.privateKey, raw)]);
    const doc = didDocument(urls.did, raw, urls.feed);
    const fetcher = async (u: string) => {
      expect(new URL(u, "https://x.invalid").searchParams.get("id")).toBe(urls.did);
      return new Response(JSON.stringify(doc), { headers: { "content-type": "application/json" } });
    };
    const verified = await verifyBundle(signed, await labelForId(urls.did), { fetcher });
    expect(verified.manifest.did).toBe(urls.did);
    // Another key isn't the app's.
    const other = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"])) as CryptoKeyPair;
    const otherRaw = new Uint8Array(await crypto.subtle.exportKey("raw", other.publicKey));
    const forged = await signBundle(wbn, urls.did, [webCryptoSigner(other.privateKey, otherRaw)]);
    await expect(verifyBundle(forged, await labelForId(urls.did), { fetcher })).rejects.toThrow();
  });
});

describe("paths", () => {
  it("names a store's DIDs on Mint's host", () => {
    expect(mintUrls(ORIGIN, "acme", "todo")).toEqual({
      did: "did:web:appos.assistant-ui.workers.dev:mint:acme:todo",
      didDocument: `${ORIGIN}/mint/acme/todo/did.json`,
      feed: `${ORIGIN}/mint/acme/todo/updates.json`,
    });
  });

  it("parses only Mint's public files", () => {
    expect(parseMintPath("/mint/acme/todo/did.json")).toEqual({ store: "acme", app: "todo", file: "did.json" });
    expect(parseMintPath("/mint/acme/todo/updates.json")).toEqual({ store: "acme", app: "todo", file: "updates.json" });
    expect(parseMintPath("/mint/acme/catalog.json")).toEqual({ store: "acme", file: "catalog.json" });
    for (const bad of ["/mint/acme/did.json", "/mint/acme/todo/catalog.json", "/mint/Acme/todo/did.json", "/mint/acme/todo/x.json", "/mint/acme/../did.json", "/mint/acme/todo/did.json/x"]) {
      expect(parseMintPath(bad), bad).toBeUndefined();
    }
  });
});

describe("promotionKind", () => {
  const d = (id: string, build: number): Deployment => ({ id, app: "todo", build, version: "1", hash: "h", created: 0, by: "u" });
  const p = (deployment: string, build: number): Promotion => ({ deployment, build, at: 0, by: "u" });

  it("promotes a newer build as it is, restamps an older one, and leaves the current one", () => {
    expect(promotionKind(d("a", 1), [])).toBe("as-is");
    expect(promotionKind(d("c", 3), [p("b", 2), p("a", 1)])).toBe("as-is");
    expect(promotionKind(d("a", 1), [p("b", 2), p("a", 1)])).toBe("restamp");
    expect(promotionKind(d("b", 2), [p("b", 2)])).toBe("current");
    // A preview below a build production once listed is restamped too: installed copies ran that build.
    expect(promotionKind(d("x", 2), [p("r", 4), p("c", 3)])).toBe("restamp");
  });
});
