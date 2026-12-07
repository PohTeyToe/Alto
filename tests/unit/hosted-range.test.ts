// @vitest-environment happy-dom
// Adding an app its host serves (src/lib/hosted.ts readHosted, AUI-745): what it asks the host for. The page's name
// and icon come from its HTML (DOMParser), hence happy-dom.
import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import { packFiles } from "../../src/lib/pack";
import { didKeyFor } from "../../src/lib/swbn/identity";
import { signBundle, type Signer } from "../../src/lib/swbn/integrity";

const key = crypto.generateKeyPairSync("ed25519").privateKey;
const raw = new Uint8Array(Buffer.from(crypto.createPublicKey(key).export({ format: "jwk" }).x!, "base64url"));
const signer: Signer = { key: { type: "ed25519", raw }, sign: async (data) => new Uint8Array(crypto.sign(null, data, key)) };
const did = didKeyFor(raw);

describe("adding an app its host serves (src/lib/hosted.ts readHosted)", () => {
  it("reads a small-file bundle in a few ranges, and no byte twice", async () => {
    // Small files only, past the 64 KB head read: the head read already holds the first files, which the prefetches
    // that follow it (two, at once) must not ask the host for again.
    const small = Array.from({ length: 40 }, (_, i) => ({ path: `/js/part-${i}.js`, body: new Uint8Array(crypto.randomBytes(4096)) }));
    const swbn = await signBundle(
      packFiles([
        { path: "/index.html", body: '<!doctype html><title>Small</title><link rel="manifest" href="app.webmanifest"><link rel="icon" href="icon.svg"><h1>hi</h1>' },
        { path: "/app.webmanifest", body: JSON.stringify({ name: "Small", version: "1.0.0", appos: { build: 1 } }) },
        { path: "/icon.svg", body: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><rect width="8" height="8"/></svg>' },
        ...small,
      ]),
      did,
      [signer],
    );
    expect(swbn.length).toBeGreaterThan(2 * 64 * 1024);
    const reads: [number, number][] = [];
    const fetcher = async (_url: RequestInfo | URL, init?: RequestInit) => {
      const [, a, b] = /^bytes=(\d+)-(\d+)$/.exec(new Headers(init?.headers).get("range") ?? "")!;
      const bytes = swbn.slice(Number(a), Number(b) + 1);
      reads.push([Number(a), Number(a) + bytes.length]);
      return new Response(bytes, { status: 206 });
    };
    const real = globalThis.fetch;
    globalThis.fetch = fetcher as typeof fetch;
    try {
      const { readHosted } = await import("../../src/lib/hosted");
      const read = await readHosted("https://host.example/app.swbn");
      expect(read.name).toBe("Small");
    } finally {
      globalThis.fetch = real;
    }
    // No byte read twice: the reads don't overlap, and together they are at most the bundle (its files, all small,
    // are all read: the head read and one more).
    const sorted = [...reads].sort((x, y) => x[0] - y[0]);
    for (let i = 1; i < sorted.length; i++) expect(sorted[i]![0], JSON.stringify(sorted)).toBeGreaterThanOrEqual(sorted[i - 1]![1]);
    expect(reads.reduce((n, [a, b]) => n + b - a, 0), JSON.stringify(sorted)).toBeLessThanOrEqual(swbn.length);
    expect(reads.length, JSON.stringify(sorted)).toBeLessThanOrEqual(2);
  });
});
