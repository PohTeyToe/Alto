// Salted origins (AUI-844 step 6): the label, the boot page's fragment, and the digest both sides of a move compare.
import { describe, expect, it } from "vitest";
import { FRAGMENT_MAX, readFragment, writeFragment } from "../../src/lib/fragment";
import { bundleUrlId, labelForId, labelIn, labelSalted } from "../../src/lib/swbn/identity";
import { canonical } from "../../sandbox/src/move";

const SALT = "A".repeat(43);
const OTHER = "B".repeat(43);
const DID = "did:web:appos-test.example.com";

describe("labelSalted", () => {
  it("is a 52-character label of its own per id and salt, never the id's own or a nested one", async () => {
    const salted = await labelSalted(DID, SALT);
    expect(salted).toMatch(/^[a-z2-7]{52}$/);
    expect(salted).toBe(await labelSalted(DID, SALT));
    for (const other of [await labelSalted(DID, OTHER), await labelSalted("did:web:other.example.com", SALT), await labelForId(DID), await labelIn(DID, SALT)]) {
      expect(other).not.toBe(salted);
    }
    await expect(labelSalted("todo.example.com", SALT)).rejects.toThrow();
  });
});

describe("bundleUrlId", () => {
  it("takes https, and http on loopback names only: an app's own origin in a local sandbox is one", () => {
    expect(bundleUrlId("http://abc.localhost:10132/apps/hello.wbn?x=1#y")).toBe("http://abc.localhost:10132/apps/hello.wbn");
    expect(bundleUrlId("https://example.com/a.wbn")).toBe("https://example.com/a.wbn");
    for (const bad of ["http://example.com/a.wbn", "http://localhost.example.com/a.wbn", "http://notlocalhost/a.wbn", "https://u:p@example.com/a.wbn"]) {
      expect(bundleUrlId(bad)).toBeUndefined();
    }
  });
});

describe("the boot page's fragment", () => {
  it("carries the salt and the app's own fragment, and reads back", () => {
    const text = writeFragment({ s: SALT, h: "#/deep?x=1" });
    expect(text).toMatch(/^#appos=[A-Za-z0-9_-]+$/);
    expect(readFragment(text)).toEqual({ v: 1, s: SALT, h: "#/deep?x=1" });
  });

  it("takes a well-formed salt and version 1 only; anything else isn't appOS's", () => {
    const enc = (o: unknown) => `#appos=${Buffer.from(JSON.stringify(o)).toString("base64url")}`;
    expect(readFragment(enc({ v: 1, s: "short", h: "no hash sign" }))).toEqual({ v: 1 });
    expect(readFragment(enc({ v: 2, s: SALT }))).toBeUndefined();
    expect(readFragment(`#appos=${"A".repeat(FRAGMENT_MAX + 1)}`)).toBeUndefined();
    for (const hash of ["", "#/route", "#appos=%%%", "#appos=e30", "#other=1"]) expect(readFragment(hash)).toBeUndefined();
  });
});

describe("the move's digest", () => {
  it("is the same for a structured clone of a value, and differs for any change in it", async () => {
    const value = {
      b: [1, -0, NaN, 2n, "s", null, undefined, true],
      a: new Date(5),
      m: new Map<unknown, unknown>([["k", new Set([1, 2])]]),
      bytes: new Uint8Array([1, 2, 3]),
      buf: new Uint8Array([4]).buffer,
      blob: new Blob(["hi"], { type: "text/plain" }),
      re: /x/g,
    };
    const same = await canonical(structuredClone(value));
    expect(same).toBe(await canonical(value));
    for (const changed of [
      { ...value, bytes: new Uint8Array([1, 2, 4]) },
      { ...value, blob: new Blob(["ho"], { type: "text/plain" }) },
      { ...value, b: [1, 0, NaN, 2n, "s", null, undefined, true] },
      { ...value, a: new Date(6) },
      { ...value, m: new Map([["k", new Set([2, 1])]]) },
    ]) {
      expect(await canonical(changed)).not.toBe(same);
    }
  });
});

describe("ownSandbox", () => {
  it("is the sandbox an app's own page runs in, and nothing for a site", async () => {
    const { ownSandbox } = await import("../../packages/appos-host/src/embed");
    const L = "a".repeat(52);
    expect(ownSandbox({ protocol: "https:", hostname: `${L}.apps.auiusercontent.com`, port: "" })).toBe("https://{key}.apps.auiusercontent.com");
    expect(ownSandbox({ protocol: "http:", hostname: `${L}.localhost`, port: "10132" })).toBe("http://{key}.localhost:10132");
    expect(ownSandbox({ protocol: "https:", hostname: "example.com", port: "" })).toBeUndefined();
    expect(ownSandbox({ protocol: "https:", hostname: `${L.slice(1)}.example.com`, port: "" })).toBeUndefined();
  });
});
