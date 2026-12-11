import { describe, expect, it } from "vitest";
import { originLabel } from "../../sandbox/src/config";
import {
  checkIdentity,
  claimedHandle,
  didKeyFor,
  keysFromDidDocument,
  labelForId,
  labelForUrl,
  labelIn,
  isAppLabel,
  KeysChangedError,
  parseDid,
  type KeyResolver,
} from "../../src/lib/swbn/identity";
import { base32, base58btc, formatKey, fromBase58btc, parseMultikey, toBase64Url, toMultikey } from "../../src/lib/swbn/keys";

const raw1 = new Uint8Array(32).fill(1);
const raw2 = new Uint8Array(32).fill(2);
const K1 = formatKey({ type: "ed25519", raw: raw1 });
const K2 = formatKey({ type: "ed25519", raw: raw2 });
const WEB = "did:web:simonfarshid.com:apps:todo";
const WEB_LABEL = "omz3ffcp7w46bk5ec74ju3e36tr7npwny2coz4aljhzbezzdl2yq"; // python3: base64.b32encode(sha256(did))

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
    expect(parseDid("did:web:example.com:a%20b")).toMatchObject({ url: "https://example.com/a%20b/did.json" });
  });

  it("refuses unsupported or unsafe DIDs", () => {
    for (const bad of [
      "did:web:localhost",
      "did:web:1.2.3.4",
      "did:web:Example.com",
      "did:web:example.com%3A8443", // ports
      "did:web:example.com%3a8443",
      "did:web:example.com:a%2fb", // lowercase hex
      "did:web:example.com:%41pps", // an encoded unreserved character
      "did:web:example.com:a?x", // query
      "did:web:example.com#frag", // fragment
      "did:web:example.com:a#frag",
      "did:web:printer.local", // special-use names
      "did:web:x.localhost",
      "did:web:router.home.arpa",
      "did:web:127.0.0.1",
      "did:web:EXAMPLE.com",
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
  it("is base32 of SHA-256 of the DID, all 52 characters, for every method", async () => {
    const dids = [WEB, "did:web:simonfarshid.com", "did:plc:ewvi7nxzyoun6zhxrhs64oiz", didKeyFor(raw1), "did:web:example.com:Apps"];
    for (const did of dids) {
      const label = await labelForId(did);
      expect(label, did).toMatch(/^[a-z2-7]{52}$/);
      expect(label.length).toBeLessThanOrEqual(63);
      expect(isAppLabel(label)).toBe(true);
      const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(did)));
      expect(label).toBe(base32(digest));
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
    for (const label of ["dev-" + "a".repeat(48), "a-" + "b".repeat(50), "mac-mini", "abc", "a".repeat(32)]) {
      expect(isAppLabel(label), label).toBe(false);
    }
    expect(isAppLabel("A".repeat(52))).toBe(false);
  });

  it("gives an app inside other pages a label of its own for that exact chain (frame-policy.ts)", async () => {
    const appos = "https://app-os.assistant-ui.workers.dev";
    const A = `https://${await labelForId("did:web:a.example")}.apps.auiusercontent.com`;
    const C = `https://${await labelForId("did:web:c.example")}.apps.auiusercontent.com`;
    expect(await labelIn(WEB)).toBe(WEB_LABEL);
    expect(await labelIn("https://site.example/app.wbn")).toBe(await labelForUrl("https://site.example/app.wbn"));
    const inA = await labelIn(WEB, [A, appos]);
    // A DNS label (63 at most) at any depth, never another app's own label, and one per id, chain and order.
    expect(inA).toMatch(/^[a-z2-7]{52}$/);
    expect(isAppLabel(inA)).toBe(true);
    const deep = await labelIn(WEB, Array.from({ length: 40 }, (_, i) => `https://${"x".repeat(52)}${i}.apps.auiusercontent.com`));
    expect(deep).toMatch(/^[a-z2-7]{52}$/);
    const others = [
      WEB_LABEL,
      await labelIn(WEB, [C, appos]),
      await labelIn(WEB, [appos, A]),
      await labelIn(WEB, [A]),
      await labelIn(WEB, [A, appos, appos]),
      await labelIn("did:web:simonfarshid.com", [A, appos]),
      // The chain's items can't run together: JSON keeps them apart.
      await labelIn(WEB, [`${A}","${appos}`]),
    ];
    for (const other of others) expect(other).not.toBe(inA);
    await expect(labelIn("todo.example.com", [A])).rejects.toThrow();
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
  const vm = (frag: string, extra: object) => ({ id: `${did}#${frag}`, controller: did, ...extra });
  const mk = (raw: Uint8Array) => ({ type: "Multikey", publicKeyMultibase: toMultikey({ type: "ed25519", raw }) });

  it("reads keys from assertionMethod: embedded or same-document references", () => {
    const p256x = new Uint8Array(32).fill(5);
    const p256y = new Uint8Array(32).fill(6);
    const keys = keysFromDidDocument(
      {
        id: did,
        verificationMethod: [
          vm("a", mk(raw1)),
          vm("c", { type: "JsonWebKey2020", publicKeyJwk: { kty: "EC", crv: "P-256", x: toBase64Url(p256x), y: toBase64Url(p256y) } }),
          vm("auth-only", mk(new Uint8Array(32).fill(8))),
        ],
        assertionMethod: [
          `${did}#a`,
          `${did}#c`,
          vm("b", { type: "JsonWebKey2020", publicKeyJwk: { kty: "OKP", crv: "Ed25519", x: toBase64Url(raw2) } }),
        ],
        authentication: [`${did}#auth-only`],
      },
      did,
    );
    expect(keys).toEqual([K1, formatKey({ type: "ecdsa-p256", raw: Uint8Array.from([2, ...p256x]) }), K2]);
  });

  it("matches the live demo document's shape", () => {
    const demo = "did:web:simonfarshid.com:apps:notes";
    const doc = {
      "@context": ["https://www.w3.org/ns/did/v1", "https://w3id.org/security/multikey/v1"],
      id: demo,
      verificationMethod: [
        { id: `${demo}#key-1`, type: "Multikey", controller: demo, publicKeyMultibase: "z6MkkicQsGEuTPh3kKXb8qNSVxy43tf5q8N4nWCya8GBtmFe" },
      ],
      authentication: [`${demo}#key-1`],
      assertionMethod: [`${demo}#key-1`],
    };
    expect(keysFromDidDocument(doc, demo)).toHaveLength(1);
  });

  it("skips keys that are not usable or not this DID's own", () => {
    const keys = keysFromDidDocument(
      {
        id: did,
        verificationMethod: [vm("a", mk(raw1)), { id: "did:web:evil.com#x", controller: "did:web:evil.com", ...mk(raw2) }],
        assertionMethod: [
          "did:web:evil.com#x", // another document: never dereferenced
          "https://evil.com/key.json",
          vm("k1", { type: "Multikey", publicKeyMultibase: "zQ3shokFTS3brHcDQrn82RUDfCZESWL1ZdCEJwekUDPQiYBme" }), // secp256k1
          { id: `${did}#nocontroller`, ...mk(raw2) },
          { ...vm("wrongctl", mk(raw2)), controller: "did:web:evil.com" },
          { id: "did:web:evil.com#y", controller: did, ...mk(raw2) },
          "junk",
          null,
        ],
      },
      did,
    );
    expect(keys).toEqual([]);
    // verificationMethod alone (no assertionMethod) lists nothing.
    expect(keysFromDidDocument({ id: did, verificationMethod: [vm("a", mk(raw1))] }, did)).toEqual([]);
  });

  it("ignores documents for another DID", () => {
    expect(keysFromDidDocument({ id: "did:web:evil.com", assertionMethod: [vm("a", mk(raw1))] }, did)).toEqual([]);
    expect(keysFromDidDocument({ id: `${did}:x`, assertionMethod: [vm("a", mk(raw1))] }, did)).toEqual([]);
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
  assertionMethod: raws.map((raw, i) => ({ id: `${did}#k${i}`, type: "Multikey", controller: did, publicKeyMultibase: toMultikey({ type: "ed25519", raw }) })),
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

  it("pins the first keys; a new key needs a pinned co-signer or a takeover", async () => {
    const first = await checkIdentity(WEB, [K1], WEB_LABEL, { fetcher: proxy(docWith(WEB, raw1)).fetcher });
    expect(first).toMatchObject({ pinnedKeys: [K1], keysChanged: false });
    const both = proxy(docWith(WEB, raw1, raw2)).fetcher;
    const onlyNew = proxy(docWith(WEB, raw2)).fetcher;

    // Listed by the DID, but never seen here and not endorsed: refused.
    const err = await checkIdentity(WEB, [K2], WEB_LABEL, { fetcher: both, previous: first }).catch((e) => e);
    expect(err).toBeInstanceOf(KeysChangedError);
    expect(err.code).toBe("keys-changed");

    // Rotation: the bundle is co-signed by the pinned key. The old key may
    // already be gone from the document.
    const rotated = await checkIdentity(WEB, [K2, K1], WEB_LABEL, { fetcher: onlyNew, previous: first });
    expect(rotated).toMatchObject({ keys: [K2], pinnedKeys: [K2], keysChanged: true });
    // From then on the new key alone is enough, and the old one is not.
    expect(await checkIdentity(WEB, [K2], WEB_LABEL, { fetcher: onlyNew, previous: rotated })).toMatchObject({ pinnedKeys: [K2] });
    await expect(checkIdentity(WEB, [K1], WEB_LABEL, { fetcher: onlyNew, previous: rotated })).rejects.toThrow(/does not list/);

    // Takeover: accepted, pins only the new key.
    const taken = await checkIdentity(WEB, [K2], WEB_LABEL, { fetcher: onlyNew, previous: first, takeover: true });
    expect(taken).toMatchObject({ pinnedKeys: [K2], keysChanged: true });
    // A takeover never accepts a key the document doesn't list.
    await expect(checkIdentity(WEB, [K1], WEB_LABEL, { fetcher: onlyNew, previous: first, takeover: true })).rejects.toThrow(/does not list/);
  });

  it("a pinned key still listed keeps working when others are added", async () => {
    const first = await checkIdentity(WEB, [K1], WEB_LABEL, { fetcher: proxy(docWith(WEB, raw1)).fetcher });
    const next = await checkIdentity(WEB, [K1], WEB_LABEL, { fetcher: proxy(docWith(WEB, raw1, raw2)).fetcher, previous: first });
    expect(next).toMatchObject({ pinnedKeys: [K1], keysChanged: false });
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
