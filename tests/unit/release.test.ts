// Versions and builds (src/lib/swbn/release.ts): builds order, versions are
// display text, and apps from before builds keep their dot-number order.
import { describe, expect, it } from "vitest";
import {
  asRelease,
  compareReleases,
  maxRelease,
  releaseError,
  releaseLabel,
  releaseLess,
  sameRelease,
} from "../../src/lib/swbn/release";

describe("ordering", () => {
  it("orders by build when both have one, whatever the version text says", () => {
    expect(compareReleases({ version: "0.0.1", build: 5 }, { version: "9.0.0", build: 4 })).toBe(1);
    expect(compareReleases({ version: "2.0.0", build: 4 }, { version: "1.0.0", build: 5 })).toBe(-1);
    expect(compareReleases({ version: "a", build: 7 }, { version: "b", build: 7 })).toBe(0);
    expect(compareReleases({ build: 10 }, { build: 9 })).toBe(1);
  });

  it("orders apps without builds by their dot-numbers, as before", () => {
    expect(compareReleases({ version: "1.10.0" }, { version: "1.9.9" })).toBe(1);
    expect(compareReleases({ version: "1.0" }, { version: "1.0.0" })).toBe(0);
    expect(compareReleases({ version: "1.0.0.1" }, { version: "1.0.0" })).toBe(1);
    expect(compareReleases({}, { version: "0.1" })).toBe(-1);
    expect(compareReleases({ version: "junk" }, { version: "0" })).toBe(0);
  });

  it("puts every build above every legacy version: 0.0.1 with a build updates 1.0.0", () => {
    // The docs app shipped 1.0.0 without a build; its next release is 0.0.1 with one.
    expect(releaseLess({ version: "1.0.0" }, { version: "0.0.1", build: 1 })).toBe(true);
    expect(releaseLess({ version: "1.0.0" }, { version: "0.0.1", build: 2 })).toBe(true);
    expect(releaseLess({ version: "99.0.0.1" }, { version: "0.0.1", build: 1 })).toBe(true);
    // And never back: a legacy bundle is older than any build.
    expect(releaseLess({ version: "9.0.0" }, { version: "0.0.1", build: 1 })).toBe(true);
    expect(compareReleases({ version: "9.0.0" }, { version: "0.0.1", build: 1 })).toBe(-1);
  });

  it("the higher of two, and the same build", () => {
    expect(maxRelease({ version: "1.0.0" }, { version: "0.0.1", build: 1 })).toEqual({ version: "0.0.1", build: 1 });
    expect(maxRelease({ build: 3 }, { build: 2 })).toEqual({ build: 3 });
    expect(sameRelease({ version: "0.0.1", build: 3 }, { version: "other", build: 3 })).toBe(true);
    expect(sameRelease({ version: "1.0.0" }, { version: "1.0.0" })).toBe(true);
    expect(sameRelease({ version: "1.0.0" }, { version: "1.0.0", build: 1 })).toBe(false);
  });
});

describe("validation and labels", () => {
  it("needs dot-numbers only without a build", () => {
    expect(releaseError({ version: "1.2.3" })).toBeUndefined();
    expect(releaseError({})).toBeUndefined();
    expect(releaseError({ version: "1.0-beta" })).toMatch(/not like 1\.2\.3/);
    expect(releaseError({ version: "1.0.1-dev", build: 3 })).toBeUndefined();
    expect(releaseError({ version: "1.0.0 (dev 3)", build: 3 })).toBeUndefined();
    expect(releaseError({ version: "x".repeat(65), build: 3 })).toMatch(/64/);
    expect(releaseError({ version: "a\nb", build: 3 })).toMatch(/64/);
    expect(releaseError({ version: "1", build: 0 })).toMatch(/whole number/);
    expect(releaseError({ version: "1", build: 2 ** 31 })).toMatch(/whole number/);
  });

  it("reads stored releases, old version strings included", () => {
    expect(asRelease("1.0.0")).toEqual({ version: "1.0.0" });
    expect(asRelease({ version: "0.0.1", build: 4 })).toEqual({ version: "0.0.1", build: 4 });
    expect(asRelease({ version: "0.0.1", build: "4" } as never)).toEqual({ version: "0.0.1" });
    expect(asRelease(undefined)).toEqual({});
  });

  it("labels builds like App info shows them", () => {
    expect(releaseLabel({ version: "2.3.1", build: 42 })).toBe("2.3.1 (42)");
    expect(releaseLabel({ version: "1.0.0" })).toBe("1.0.0");
    expect(releaseLabel({ build: 3 })).toBe("build 3");
    expect(releaseLabel({})).toBe("0");
  });
});
