import { describe, expect, it } from "vitest";
import { appFileName, publisherLabel } from "../../src/lib/apps";

const KEY = "did:key:z6MkiTBz1ymuepAQ4HEHYSF1H8quG5GLVVQR3djdX3mDooWp";

describe("publisherLabel", () => {
  it("did:key apps: created here, imported unsigned, or someone else's", () => {
    expect(publisherLabel({ bundleId: KEY, provenance: "created" }).text).toBe("Made on this device");
    expect(publisherLabel({ bundleId: KEY, provenance: "imported", signedHere: KEY })).toEqual({
      text: "Unsigned",
      verified: false,
      unsigned: true,
    });
    expect(publisherLabel({ bundleId: KEY, source: { kind: "file", value: "x.swbn" } }).text).toBe("Unverified publisher");
  });

  it("older installs without provenance", () => {
    expect(publisherLabel({ bundleId: KEY, signedHere: KEY, source: { kind: "file", value: "a.wbn" } }).text).toBe("Unsigned");
    expect(publisherLabel({ bundleId: KEY, signedHere: KEY, source: { kind: "url", value: "https://x/a.wbn" } }).text).toBe("Unsigned");
    expect(publisherLabel({ bundleId: KEY, source: { kind: "push", value: "todo" } }).text).toBe("Made on this device");
    expect(publisherLabel({ bundleId: KEY, signedHere: KEY, source: { kind: "dev", value: "x" } }).text).toBe("Made on this device");
  });

  it("did:web apps say who, with a check once verified", () => {
    const id = "did:web:simonfarshid.com:apps:notes";
    expect(publisherLabel({ bundleId: id }).text).toBe("by simonfarshid.com");
    expect(publisherLabel({ bundleId: id, verifiedId: id }).text).toBe("by simonfarshid.com ✓");
  });
});

describe("appFileName", () => {
  it("is <name>-<version>.swbn", () => {
    expect(appFileName({ name: "Todo", version: "1.2.0" })).toBe("Todo-1.2.0.swbn");
    expect(appFileName({ name: "My Notes / v2" })).toBe("My-Notes-v2-0.swbn");
    expect(appFileName({ name: "  " })).toBe("app-0.swbn");
  });
});
