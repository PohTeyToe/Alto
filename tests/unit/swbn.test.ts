import crypto from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { BundleBuilder } from "wbn";
import { NodeCryptoSigningStrategy, SignedWebBundle } from "wbn-sign";
import { CborError, decodeCbor, encodeCbor, readCbor } from "../../src/lib/swbn/cbor";
import {
  MAGIC,
  VERSION,
  dataToBeSigned,
  decompressP256,
  derToRaw,
  innerBundle,
  isSigned,
  isWebBundle,
  parseSignedBundle,
  sha512,
  signBundle,
  verifySignatures,
  webCryptoSigner,
  type Signer,
} from "../../src/lib/swbn/integrity";
import { base32, fromBase64, normalizeKey, parseKey, toBase64Url } from "../../src/lib/swbn/keys";

const vectors = JSON.parse(
  readFileSync(resolve(import.meta.dirname, "../fixtures/swbn-vectors.json"), "utf8"),
);
const b64 = (s: string) => new Uint8Array(Buffer.from(s, "base64"));
const hex = (s: string) => Uint8Array.from(Buffer.from(s.replace(/\s/g, ""), "hex"));

function wbn(body = "hi") {
  const b = new BundleBuilder("b2");
  b.addExchange("/", 200, { "content-type": "text/html" }, body);
  b.setPrimaryURL("/");
  return b.createBundle();
}

async function newSigner(): Promise<Signer> {
  const pair = (await crypto.subtle.generateKey({ name: "Ed25519" }, false, ["sign", "verify"])) as unknown as CryptoKeyPair;
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  return webCryptoSigner(pair.privateKey, raw);
}

describe("CBOR", () => {
  it("round-trips the types integrity blocks use", () => {
    const value = [new Uint8Array([1, 2]), "héllo", 0, 23, 24, 255, 256, 65536, 2 ** 32, -1, -25, true, false, null,
      new Map<any, any>([["b", 1], ["a", [2]]])];
    const bytes = encodeCbor(value as any);
    expect(decodeCbor(bytes)).toEqual(value);
  });

  it("encodes known bytes (RFC 8949 appendix A)", () => {
    expect([...encodeCbor(0)]).toEqual([0x00]);
    expect([...encodeCbor(24)]).toEqual([0x18, 0x18]);
    expect([...encodeCbor(1000)]).toEqual([0x19, 0x03, 0xe8]);
    expect([...encodeCbor(-100)]).toEqual([0x38, 0x63]);
    expect([...encodeCbor("IETF")]).toEqual([0x64, 0x49, 0x45, 0x54, 0x46]);
    expect([...encodeCbor([1, [2, 3]])]).toEqual([0x82, 0x01, 0x82, 0x02, 0x03]);
  });

  it("sorts map keys deterministically", () => {
    const a = encodeCbor(new Map<any, any>([["bb", 1], ["a", 2], ["c", 3]]));
    expect(Buffer.from(a).toString("hex")).toBe("a3616102616303626262" + "01");
  });

  it("reports byte ranges of nested items", () => {
    const bytes = encodeCbor([new Uint8Array(3), new Map([["k", "v"]])]);
    const item = readCbor(bytes);
    expect(item.end).toBe(bytes.length);
    expect(item.items![1].start).toBe(5);
    expect(bytes.subarray(item.items![1].start, item.items![1].end)).toEqual(encodeCbor(new Map([["k", "v"]])));
  });

  it("rejects non-deterministic and unsupported input", () => {
    const bad: [string, string][] = [
      ["1817", "non-minimal"], // 23 in two bytes
      ["190017", "non-minimal"],
      ["9f01ff", "indefinite"],
      ["c11a514b67b0", "tags"],
      ["f93c00", "floats"],
      ["a2616101616102", "duplicate"],
      ["62c328", "UTF-8"],
      ["590100", "past the end"],
      ["8201", "past the end"], ["18", "end of data"],
    ];
    for (const [h, msg] of bad) {
      expect(() => decodeCbor(hex(h)), h).toThrow(CborError);
      expect(() => decodeCbor(hex(h)), h).toThrow(new RegExp(msg));
    }
    expect(() => decodeCbor(hex("0000"))).toThrow(/trailing/);
  });

  it("rejects absurd nesting", () => {
    expect(() => decodeCbor(new Uint8Array(40).fill(0x81))).toThrow(/deeply/);
  });
});

describe("keys", () => {
  it("base32 matches RFC 4648 test vectors (lowercase, unpadded)", () => {
    const enc = (s: string) => base32(new TextEncoder().encode(s));
    expect(enc("")).toBe("");
    expect(enc("f")).toBe("my");
    expect(enc("fo")).toBe("mzxq");
    expect(enc("foobar")).toBe("mzxw6ytboi");
    expect(base32(new Uint8Array(32).fill(255))).toHaveLength(52);
  });

  it("parses base64 and base64url keys to one canonical form", () => {
    const raw = new Uint8Array(32).map((_, i) => i * 8 + 3);
    const std = Buffer.from(raw).toString("base64");
    const url = toBase64Url(raw);
    expect(std).not.toBe(url);
    expect(normalizeKey(`ed25519:${std}`)).toBe(`ed25519:${url}`);
    expect(normalizeKey(`ED25519:${url}`)).toBe(`ed25519:${url}`);
    expect(fromBase64(url)).toEqual(raw);
  });

  it("rejects keys of the wrong size or type", () => {
    expect(parseKey("ed25519:" + toBase64Url(new Uint8Array(31)))).toBeUndefined();
    expect(parseKey("rsa:" + toBase64Url(new Uint8Array(32)))).toBeUndefined();
    expect(parseKey("ed25519:not base64!")).toBeUndefined();
    expect(parseKey("ecdsa-p256:" + toBase64Url(new Uint8Array(33).fill(4)))).toBeUndefined();
    expect(parseKey(42)).toBeUndefined();
  });
});

describe("integrity block", () => {
  it("parses wbn-sign output", () => {
    const bytes = b64(vectors.ed25519Domain.swbn);
    expect(isSigned(bytes)).toBe(true);
    expect(isWebBundle(bytes)).toBe(false);
    const signed = parseSignedBundle(bytes);
    expect(signed.webBundleId).toBe("todo.example.com");
    expect(signed.signatures).toHaveLength(1);
    expect(signed.signatures[0].key.type).toBe("ed25519");
    expect(signed.bundle).toEqual(b64(vectors.wbn));
    expect(innerBundle(bytes)).toEqual(b64(vectors.wbn));
    expect(innerBundle(b64(vectors.wbn))).toEqual(b64(vectors.wbn));
  });

  it("writes magic, version 2b (32 62 00 00) and the webBundleId", async () => {
    const out = await signBundle(wbn(), "todo.example.com", [await newSigner()]);
    const value = readCbor(out).value as unknown[];
    expect(value[0]).toEqual(MAGIC);
    expect([...(value[1] as Uint8Array)]).toEqual([0x32, 0x62, 0, 0]);
    expect(value[1]).toEqual(VERSION);
    expect((value[2] as Map<string, string>).get("webBundleId")).toBe("todo.example.com");
    expect([...out.subarray(0, 10)]).toEqual([0x84, 0x48, ...MAGIC]);
  });

  it("refuses unsigned bundles, bad magic, bad versions and empty signature lists", () => {
    expect(() => parseSignedBundle(wbn())).toThrow(/unsigned/);
    const block = (version: Uint8Array, sigs: unknown[]) =>
      new Uint8Array([...encodeCbor([MAGIC, version, new Map([["webBundleId", "a.b.c"]]), sigs as any]), ...wbn()]);
    const sig = [[new Map([["ed25519PublicKey", new Uint8Array(32)]]), new Uint8Array(64)]];
    expect(() => parseSignedBundle(block(Uint8Array.from([0x31, 0x62, 0, 0]), sig))).toThrow(/version/);
    // The explainer's "2\0\0\0" is not what implementations write; refused.
    expect(() => parseSignedBundle(block(Uint8Array.from([0x32, 0, 0, 0]), sig))).toThrow(/version/);
    expect(() => parseSignedBundle(block(VERSION, []))).toThrow(/no signatures/);
    expect(() => parseSignedBundle(block(VERSION, [[new Map([["rsaPublicKey", new Uint8Array(32)]]), new Uint8Array(64)]]))).toThrow(/exactly one ed25519PublicKey/);
    expect(() => parseSignedBundle(block(VERSION, [[new Map([["ed25519PublicKey", new Uint8Array(31)]]), new Uint8Array(64)]]))).toThrow(/ed25519PublicKey/);
    const noId = new Uint8Array([...encodeCbor([MAGIC, VERSION, new Map(), []]), ...wbn()]);
    expect(() => parseSignedBundle(noId)).toThrow(/webBundleId/);
  });

  it("refuses unknown signature attributes", async () => {
    const signer = await newSigner();
    const inner = wbn();
    const attrs = new Map<string, any>([["ed25519PublicKey", signer.key.raw], ["note", "x"]]);
    const attrBytes = encodeCbor(attrs);
    const stripped = encodeCbor([MAGIC, VERSION, new Map([["webBundleId", "a.b.c"]]), []]);
    const sig = await signer.sign(dataToBeSigned(await sha512(inner), stripped, attrBytes));
    const bytes = new Uint8Array([
      ...encodeCbor([MAGIC, VERSION, new Map([["webBundleId", "a.b.c"]]), [[attrs, sig]]]),
      ...inner,
    ]);
    expect(() => parseSignedBundle(bytes)).toThrow(/exactly one/);
  });

  it("writes exactly what wbn-sign writes (known answer)", async () => {
    const key = crypto.createPrivateKey({
      key: Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), Buffer.from(vectors.ed25519Seed, "hex")]),
      format: "der",
      type: "pkcs8",
    });
    const pub = crypto.createPublicKey(key).export({ format: "jwk" }).x!;
    const signer: Signer = {
      key: { type: "ed25519", raw: new Uint8Array(Buffer.from(pub, "base64url")) },
      sign: async (data) => new Uint8Array(crypto.sign(null, data, key)),
    };
    const ours = await signBundle(b64(vectors.wbn), "todo.example.com", [signer], { files: false });
    expect(Buffer.from(ours).toString("base64")).toBe(vectors.ed25519Domain.swbn);
  });
});

describe("signature verification", () => {
  it("verifies Ed25519 vectors from wbn-sign", async () => {
    const keys = await verifySignatures(parseSignedBundle(b64(vectors.ed25519Domain.swbn)));
    expect(keys).toEqual([vectors.ed25519PublicKey]);
  });

  it("verifies ECDSA P-256 vectors from wbn-sign (DER signature, compressed key)", async () => {
    const keys = await verifySignatures(parseSignedBundle(b64(vectors.ecdsaDomain.swbn)));
    expect(keys).toEqual([vectors.ecdsaP256PublicKey]);
  });

  it("verifies bundles with two signatures", async () => {
    const keys = await verifySignatures(parseSignedBundle(b64(vectors.bothKeys.swbn)));
    expect(keys).toEqual([vectors.ed25519PublicKey, vectors.ecdsaP256PublicKey]);
  });

  it("signs the same bytes as wbn-sign (known answer)", async () => {
    // Ed25519 is deterministic: re-signing wbn-sign's signed data with the
    // vector's seed must give wbn-sign's exact signature.
    const signed = parseSignedBundle(b64(vectors.ed25519Domain.swbn));
    const key = crypto.createPrivateKey({
      key: Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), Buffer.from(vectors.ed25519Seed, "hex")]),
      format: "der",
      type: "pkcs8",
    });
    const data = dataToBeSigned(await sha512(signed.bundle), signed.stripped, signed.signatures[0].attributes);
    expect(new Uint8Array(crypto.sign(null, data, key))).toEqual(signed.signatures[0].signature);
    // And wbn-sign, run now, still makes the committed vector.
    const again = await SignedWebBundle.fromWebBundle(b64(vectors.wbn), [new NodeCryptoSigningStrategy(key)], {
      webBundleId: "todo.example.com",
    });
    expect(Buffer.from(again.getSignedWebBundleBytes()).toString("base64")).toBe(vectors.ed25519Domain.swbn);
  });

  it("round-trips appOS's own signatures", async () => {
    const signer = await newSigner();
    const out = await signBundle(wbn(), "k-whatever", [signer]);
    const parsed = parseSignedBundle(out);
    expect(parsed.webBundleId).toBe("k-whatever");
    expect(await verifySignatures(parsed)).toHaveLength(1);
    // Re-signing a .swbn signs its inner bundle, not the old block.
    const re = await signBundle(out, "k-other", [signer]);
    expect(parseSignedBundle(re).bundle).toEqual(wbn());
  });

  it("refuses a tampered bundle", async () => {
    const bytes = b64(vectors.ed25519Domain.swbn);
    const flipped = bytes.slice();
    flipped[flipped.length - 20] ^= 1;
    await expect(verifySignatures(parseSignedBundle(flipped))).rejects.toThrow(/does not match/);
  });

  it("refuses a changed webBundleId (it is signed)", async () => {
    const signed = parseSignedBundle(b64(vectors.ed25519Domain.swbn));
    const [sig] = signed.signatures;
    const forged = new Uint8Array([
      ...encodeCbor([MAGIC, VERSION, new Map([["webBundleId", "evil.example.com"]]), [[new Map([["ed25519PublicKey", sig.key.raw]]), sig.signature]]]),
      ...signed.bundle,
    ]);
    await expect(verifySignatures(parseSignedBundle(forged))).rejects.toThrow(/does not match/);
  });

  it("refuses a signature from a different key", async () => {
    const real = parseSignedBundle(b64(vectors.ed25519Domain.swbn));
    const other = await newSigner();
    const forged = new Uint8Array([
      ...encodeCbor([MAGIC, VERSION, new Map([["webBundleId", "todo.example.com"]]), [[new Map([["ed25519PublicKey", other.key.raw]]), real.signatures[0].signature]]]),
      ...real.bundle,
    ]);
    await expect(verifySignatures(parseSignedBundle(forged))).rejects.toThrow();
  });

  it("refuses the bundle if any one signature is bad", async () => {
    const a = await newSigner();
    const b = await newSigner();
    const bad: Signer = { key: b.key, sign: async () => new Uint8Array(64) };
    await expect(verifySignatures(parseSignedBundle(await signBundle(wbn(), "a.b.c", [a, bad])))).rejects.toThrow();
  });
});

describe("P-256 helpers", () => {
  it("decompresses points like Node does", () => {
    for (let i = 1; i < 6; i++) {
      const ecdh = crypto.createECDH("prime256v1");
      ecdh.setPrivateKey(Buffer.alloc(32, i));
      expect(decompressP256(new Uint8Array(ecdh.getPublicKey(null, "compressed")))).toEqual(
        new Uint8Array(ecdh.getPublicKey(null, "uncompressed")),
      );
    }
  });

  it("converts DER signatures to raw r||s", () => {
    const der = hex("3006020101020102");
    const raw = derToRaw(der);
    expect(raw).toHaveLength(64);
    expect(raw[31]).toBe(1);
    expect(raw[63]).toBe(2);
    expect(() => derToRaw(hex("3005020101020102"))).toThrow();
  });
});
