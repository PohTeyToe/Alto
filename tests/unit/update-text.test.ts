// The "Update to join" sheet (packages/appos-cloud): never "Draw undefined".
import { describe, expect, it } from "vitest";
import { releaseText, updateRequiredText } from "../../packages/appos-cloud/src/update-text";

describe("update-required text", () => {
  it("names the version and build the backend runs", () => {
    expect(updateRequiredText("Draw", { version: "0.0.1", build: 3, hash: "ab" }, false)).toBe(
      "This backend runs Draw 0.0.1 (3). Update to join.",
    );
    expect(updateRequiredText("Draw", { version: "2.0.0" }, true)).toBe("This room runs Draw 2.0.0. Update to join.");
    expect(updateRequiredText("Draw", { build: 4 }, false)).toBe("This backend runs Draw build 4. Update to join.");
  });

  it("never prints a missing version", () => {
    for (const details of [{}, { version: undefined }, { version: null }, { version: "" }, { version: 3 }, { build: 0 }, { build: "3" }]) {
      const text = updateRequiredText("Draw", details as Record<string, unknown>, false);
      expect(text).toBe("This backend needs a newer Draw. Update to join.");
      expect(text).not.toMatch(/undefined|null/);
    }
    expect(releaseText({})).toBeUndefined();
  });
});
