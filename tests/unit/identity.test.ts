import { describe, expect, it } from "vitest";
import { originLabel } from "../../sandbox/src/config";
import {
  checkIdentity,
  claimedHandle,
  didKeyFor,
  keysFromDidDocument,
  labelForId,
  isAppLabel,
  parseDid,
  type KeyResolver,
} from "../../src/lib/swbn/identity";
import { base32, base58btc, formatKey, fromBase58btc, parseMultikey, toBase64Url, toMultikey } from "../../src/lib/swbn/keys";

const raw1 = new Uint8Array(32).fill(1);
const raw2 = new Uint8Array(32).fill(2);
const K1 = formatKey({ type: "ed25519", raw: raw1 });
const K2 = formatKey({ type: "ed25519", raw: raw2 });
const WEB = "did:web:simonfarshid.com:apps:todo";
const WEB_LABEL = "omz3ffcp7w46bk5ec74ju3e36tr7npwn"; // python3: base64.b32encode(sha256(did))

describe("multibase and did:key", () => {
  it("matches the did:key spec test vector", () => {
    // https://w3c-ccg.github.io/did-method-key/ Ed25519 example
    const did = "did:key:z6MkiTBz1ymuepAQ4HEHYSF1H8quG5GLVVQR3djdX3mDooWp";
    const parsed = parseDid(did);
    expect(parsed?.method).toBe("key");
    if (parsed?.method !== "key") return;
    expect(parsed.key.raw).toHaveLength(32);
    expect(didKeyFor(parsed.key.raw)).toBe(did);
  });

  it("base58btc round-trips, leading zeros too", () => {
    for (const bytes of [new Uint8Array([0, 0, 1, 2]), new Uint8Array(32).fill(255), new Uint8Array([0])]) {
      expect(fromBase58btc(base58btc(bytes))).toEqual(bytes);
    }
    expect(base58btc(new TextEncoder().encode("Hello World!"))).toBe("2NEpo7TZRRrLZSi2U");
    expect(fromBase58btc("0OIl")).toBeUndefined();
  });

  it("reads Ed25519 and P-256 multikeys, skips secp256k1", () => {
    expect(parseMultikey(toMultikey({ type: "ed25519", raw: raw1 }))).toEqual({ type: "ed25519", raw: raw1 });
    const p256 = Uint8Array.from([2, ...new Uint8Array(32).fill(7)]);
    expect(toMultikey({ type: "ecdsa-p256", raw: p256 })).toMatch(/^zDn/);
    expect(parseMultikey(toMultikey({ type: "ecdsa-p256", raw: p256 }))).toEqual({ type: "ecdsa-p256", raw: p256 });
    // secp256k1-pub (0xe7 0x01), as on most did:plc atproto keys.
    expect(parseMultikey(`z${base58btc(Uint8Array.from([0xe7, 0x01, 2, ...new Uint8Array(32)]))}`)).toBeUndefined();
  });

  it("rejects did:keys that are not canonical Ed25519", () => {
    expect(parseDid("did:key:zQ3shokFTS3brHcDQrn82RUDfCZESWL1ZdCEJwekUDPQiYBme")).toBeUndefined(); // secp256k1
    expect(parseDid("did:key:z6Mk")).toBeUndefined();
    expect(parseDid("did:key:6MkiTBz1ymuepAQ4HEHYSF1H8quG5GLVVQR3djdX3mDooWp")).toBeUndefined();
  });
});

describe("DIDs", () => {
  it("resolves did:web to its did.json URL", () => {
    expect(parseDid("did:web:simonfarshid.com")).toMatchObject({ method: "web", url: "https://simonfarshid.com/.well-known/did.json" });
    expect(parseDid(WEB)).toMatchObject({ url: "https://simonfarshid.com/apps/todo/did.json", path: ["apps", "todo"] });
    expect(parseDid("did:web:example.com%3A8443:u")).toMatchObject({ host: "example.com:8443", url: "https://example.com:8443/u/did.json" });
  });

  it("refuses unsupported or unsafe DIDs", () => {
    for (const bad of [
      "did:web:localhost",
      "did:web:1.2.3.4",
      "did:web:Example.com",
      "did:web:example.com%3A99999",
      "did:web:example.com::x",
      "did:web:example.com:..",
      "did:web:example.com:a/b",
      "did:web:example.com%2Fevil.com",
      "did:plc:short",
      "did:plc:ABCDEFGHIJKLMNOPQRSTUVWX",
      "did:ion:abc",
      "todo.example.com",
      "",
    ]) {
      expect(parseDid(bad), bad).toBeUndefined();
    }
    expect(parseDid("did:plc:ewvi7nxzyoun6zhxrhs64oiz")).toMatchObject({ method: "plc", url: "https://plc.directory/did:plc:ewvi7nxzyoun6zhxrhs64oiz" });
  });
});

describe("origin labels", () => {
  it("is base32 of SHA-256 of the DID, 32 characters, for every method", async () => {
    const dids = [WEB, "did:web:simonfarshid.com", "did:plc:ewvi7nxzyoun6zhxrhs64oiz", didKeyFor(raw1), "did:web:example.com%3A8443:Apps"];
    for (const did of dids) {
      const label = await labelForId(did);
      expect(label, did).toMatch(/^[a-z2-7]{32}$/);
      expect(isAppLabel(label)).toBe(true);
      const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(did)));
      expect(label).toBe(base32(digest).slice(0, 32));
    }
    // Known answer: SHA-256("did:web:simonfarshid.com:apps:todo").
    expect(await labelForId(WEB)).toBe(WEB_LABEL);
  });

  it("is deterministic and differs between DIDs", async () => {
    expect(await labelForId(WEB)).toBe(await labelForId(WEB));
    const pairs = [
      ["did:web:a.b.com:c", "did:web:a.b:com.c"],
      ["did:web:victim.com:app", "did:web:victim.com.app"],
      ["did:web:a-b.com", "did:web:a.b.com"],
    ];
    for (const [a, b] of pairs) expect(await labelForId(a)).not.toBe(await labelForId(b));
    const seen = new Set<string>();
    for (let i = 0; i < 2000; i++) seen.add(await labelForId(`did:web:example.com:u${i}`));
    expect(seen.size).toBe(2000);
  });

  it("refuses unsupported DIDs", async () => {
    await expect(labelForId("todo.example.com")).rejects.toThrow(/Not a supported DID/);
  });

  it("labels with a hyphen are never app labels", () => {
    for (const label of ["dev-abcdefghijklmnopqrstuvwxyz234567", "a-bcdefghijklmnopqrstuvwxyz234567", "mac-mini", "abc"]) {
      expect(isAppLabel(label), label).toBe(false);
    }
    expect(isAppLabel("ABCDEFGHIJKLMNOPQRSTUVWXYZ234567")).toBe(false);
  });

  it("only per-app hosts have a label", () => {
    expect(originLabel(`${WEB_LABEL}.apps.auiusercontent.com`)).toBe(WEB_LABEL);
    expect(originLabel("ABC.localhost")).toBe("abc");
    expect(originLabel("apps.auiusercontent.com")).toBeUndefined();
    expect(originLabel("a.b.apps.auiusercontent.com")).toBeUndefined();
    expect(originLabel("mac-mini.taile68139.ts.net")).toBeUndefined();
    expect(originLabel("localhost")).toBeUndefined();
  });
});

describe("DID documents", () => {
  const did = "did:web:example.com";
  const doc = (vms: unknown[], extra: object = {}) => ({ id: did, verificationMethod: vms, ...extra });

  it("reads Multikey and JWK verification methods", () => {
    const p256x = new Uint8Array(32).fill(5);
    const p256y = new Uint8Array(32).fill(6);
    const keys = keysFromDidDocument(
      doc(
        [
          { id: `${did}#a`, type: "Multikey", controller: did, publicKeyMultibase: toMultikey({ type: "ed25519", raw: raw1 }) },
          { id: `${did}#b`, type: "JsonWebKey2020", publicKeyJwk: { kty: "OKP", crv: "Ed25519", x: toBase64Url(raw2) } },
          { id: `${did}#c`, type: "JsonWebKey2020", publicKeyJwk: { kty: "EC", crv: "P-256", x: toBase64Url(p256x), y: toBase64Url(p256y) } },
          { id: `${did}#d`, type: "Multikey", publicKeyMultibase: "zQ3shokFTS3brHcDQrn82RUDfCZESWL1ZdCEJwekUDPQiYBme" },
          { id: `${did}#e`, type: "Multikey", controller: "did:web:evil.com", publicKeyMultibase: toMultikey({ type: "ed25519", raw: new Uint8Array(32).fill(9) }) },
          "junk",
        ],
        { assertionMethod: [`${did}#a`, { id: `${did}#f`, type: "Multikey", publicKeyMultibase: toMultikey({ type: "ed25519", raw: raw1 }) }] },
      ),
      did,
    );
    expect(keys).toEqual([K1, K2, formatKey({ type: "ecdsa-p256", raw: Uint8Array.from([2, ...p256x]) })]);
  });

  it("ignores documents for another DID", () => {
    expect(keysFromDidDocument({ ...doc([{ publicKeyMultibase: toMultikey({ type: "ed25519", raw: raw1 }) }]), id: "did:web:evil.com" }, did)).toEqual([]);
    expect(keysFromDidDocument(null, did)).toEqual([]);
  });

  it("reads the claimed atproto handle", () => {
    expect(claimedHandle({ alsoKnownAs: ["at://simon.bsky.social"] })).toBe("simon.bsky.social");
    expect(claimedHandle({})).toBeUndefined();
  });
});

/** A fake /__appos/did proxy. */
function proxy(answer: unknown, status = 200) {
  const calls: string[] = [];
  const fetcher = async (url: string) => {
    calls.push(url);
    if (answer instanceof Error) throw answer;
    return Response.json(answer, { status });
  };
  return { fetcher, calls };
}
const docWith = (did: string, ...raws: Uint8Array[]) => ({
  id: did,
  verificationMethod: raws.map((raw, i) => ({ id: `${did}#k${i}`, type: "Multikey", controller: did, publicKeyMultibase: toMultikey({ type: "ed25519", raw }) })),
});

describe("checkIdentity", () => {
  it("accepts a did:key app signed by its own key, offline, and refuses other keys", async () => {
    const did = didKeyFor(raw1);
    const label = await labelForId(did);
    const { fetcher, calls } = proxy(new TypeError("offline"));
    expect(await checkIdentity(did, [K1], label, { fetcher })).toMatchObject({ method: "key", keys: [K1], keysChanged: false });
    expect(calls).toHaveLength(0);
    await expect(checkIdentity(did, [K2], label)).rejects.toThrow(/not signed by the key/);
  });

  it("refuses DIDs that don't belong on this origin", async () => {
    const did = didKeyFor(raw1);
    await expect(checkIdentity(did, [K1], await labelForId(didKeyFor(raw2)))).rejects.toThrow(/does not run on this origin/);
    await expect(checkIdentity(WEB, [K1], await labelForId("did:web:simonfarshid.com"))).rejects.toThrow(/does not run on this origin/);
    await expect(checkIdentity(WEB, [K1], undefined)).rejects.toThrow(/does not belong/);
    await expect(checkIdentity("todo.example.com", [K1], "x")).rejects.toThrow(/not a supported DID/);
  });

  it("accepts a did:web app whose document lists the signing key", async () => {
    const { fetcher, calls } = proxy(docWith(WEB, raw1));
    const ok = await checkIdentity(WEB, [K1], WEB_LABEL, { fetcher, now: 5 });
    expect(ok).toMatchObject({ method: "web", keys: [K1], pinnedKeys: [K1], verifiedAt: 5, sources: ["https://simonfarshid.com/apps/todo/did.json"] });
    expect(calls).toEqual([`/__appos/did?id=${encodeURIComponent(WEB)}`]);
  });

  it("refuses a did:web app signed by an unlisted key, or with no usable keys", async () => {
    await expect(checkIdentity(WEB, [K2], WEB_LABEL, { fetcher: proxy(docWith(WEB, raw1)).fetcher })).rejects.toThrow(/does not list the key/);
    await expect(checkIdentity(WEB, [K1], WEB_LABEL, { fetcher: proxy({ error: "no" }, 404).fetcher })).rejects.toThrow(/lists no Ed25519 or P-256 keys/);
    // A document claiming another DID counts for nothing.
    await expect(checkIdentity(WEB, [K1], WEB_LABEL, { fetcher: proxy(docWith("did:web:evil.com", raw1)).fetcher })).rejects.toThrow(/lists no/);
  });

  it("uses the cached keys when the publisher can't be reached, and only then", async () => {
    const first = await checkIdentity(WEB, [K1], WEB_LABEL, { fetcher: proxy(docWith(WEB, raw1)).fetcher, now: 1 });
    const offline = proxy(new TypeError("offline")).fetcher;
    expect(await checkIdentity(WEB, [K1], WEB_LABEL, { fetcher: offline, previous: first, now: 2 })).toMatchObject({ offline: true, verifiedAt: 1 });
    const down = proxy({ error: "down" }, 502).fetcher;
    expect(await checkIdentity(WEB, [K1], WEB_LABEL, { fetcher: down, previous: first })).toMatchObject({ offline: true });
    await expect(checkIdentity(WEB, [K2], WEB_LABEL, { fetcher: offline, previous: first })).rejects.toThrow(/does not list/);
    await expect(checkIdentity(WEB, [K1], WEB_LABEL, { fetcher: offline })).rejects.toThrow(/Could not resolve/);
  });

  it("pins the first key list and flags changes the DID document makes", async () => {
    const first = await checkIdentity(WEB, [K1], WEB_LABEL, { fetcher: proxy(docWith(WEB, raw1)).fetcher });
    const rotated = await checkIdentity(WEB, [K2], WEB_LABEL, { fetcher: proxy(docWith(WEB, raw2)).fetcher, previous: first });
    expect(rotated).toMatchObject({ keys: [K2], pinnedKeys: [K1], keysChanged: true });
    await expect(checkIdentity(WEB, [K1], WEB_LABEL, { fetcher: proxy(docWith(WEB, raw2)).fetcher, previous: rotated })).rejects.toThrow(/does not list/);
  });

  it("resolves did:plc through the same proxy", async () => {
    const plc = "did:plc:ewvi7nxzyoun6zhxrhs64oiz";
    const { fetcher, calls } = proxy({ ...docWith(plc, raw1), alsoKnownAs: ["at://simon.example"] });
    expect(await checkIdentity(plc, [K1], await labelForId(plc), { fetcher })).toMatchObject({ method: "plc", keys: [K1] });
    expect(calls[0]).toBe(`/__appos/did?id=${encodeURIComponent(plc)}`);
  });

  it("takes pluggable resolvers", async () => {
    const resolver: KeyResolver = { resolveAllowedKeys: async () => ({ keys: [K2], sources: ["test"], reached: true }) };
    expect((await checkIdentity(WEB, [K2], WEB_LABEL, { resolvers: { web: resolver } })).sources).toEqual(["test"]);
    await expect(checkIdentity(WEB, [K2], WEB_LABEL, { resolvers: { web: undefined } })).rejects.toThrow(/not supported yet/);
  });
});
