// The one check of a path on an app's own origin (sandbox/src/app-path.ts), which the boot page, the sandbox's script
// on every app page and the shell's URL all use.
import { describe, expect, it } from "vitest";
import { appPath } from "../../sandbox/src/app-path";
import { RESERVED_PREFIX } from "../../sandbox/src/config";

describe("appPath", () => {
  it.each([
    ["a normal page", "/runs/4", "/runs/4"],
    ["the root", "/", "/"],
    ["a query and a hash", "/b/x?p=2#top", "/b/x?p=2#top"],
    ["a hash route", "/#/runs/4", "/#/runs/4"],
    ["dot segments", "/a/../../b", "/b"],
    ["encoded dot segments", "/a/%2e%2E/b", "/b"],
    ["a backslash inside, read as a slash", "/a\\b", "/a/b"],
    ["an encoded slash, which stays one segment", "/%2F%2Fevil.example", "/%2F%2Fevil.example"],
    ["an encoded backslash, which stays one segment", "/%5C%5Cevil.example", "/%5C%5Cevil.example"],
    ["spaces and quotes, encoded", '/a b/<c>"', "/a%20b/%3Cc%3E%22"],
    ["non-ASCII, encoded", "/café", "/caf%C3%A9"],
    ["a launch fragment, kept for the app", "/#appos-actor=lw_1&k=abc", "/#appos-actor=lw_1&k=abc"],
  ])("takes %s", (_, raw, path) => {
    expect(appPath(raw)).toBe(path);
  });

  it.each([
    ["another host", "//evil.example/x"],
    ["another host behind a backslash", "/\\evil.example/x"],
    ["another host behind two backslashes", "/\\\\evil.example"],
    ["another host behind a slash and a backslash", "/\\/evil.example"],
    ["another host behind a tab", "/\t/evil.example"],
    ["a non-ASCII host", "//évil.example/x"],
    ["a punycode host", "//xn--vil-bma.example/x"],
    ["a full URL", "https://evil.example/x"],
    ["a URL with no slashes", "https:evil.example"],
    ["javascript:", "javascript:alert(1)"],
    ["data:", "data:text/html,<script>alert(1)</script>"],
    ["a relative path", "runs/4"],
    ["a query alone", "?a=1"],
    ["a hash alone", "#a"],
    ["nothing", ""],
    ["the sandbox's own", "/__appos/boot.html"],
    ["the sandbox's own, behind dot segments", "/x/../__appos/sw.js"],
    ["the sandbox's own, behind encoded dot segments", "/x/%2e%2e/__appos/sw.js"],
    ["an overlong path", `/${"a".repeat(2048)}`],
    ["a path that encoding makes overlong", `/${"<".repeat(1000)}`],
  ])("refuses %s", (_, raw) => {
    expect(appPath(raw)).toBeUndefined();
  });

  it("takes a path of 2,048 characters, not one more", () => {
    expect(appPath(`/${"a".repeat(2047)}`)).toHaveLength(2048);
  });

  it("refuses what isn't a string", () => {
    for (const raw of [undefined, null, 4, {}, ["/a"], { toString: () => "/a" }]) expect(appPath(raw)).toBeUndefined();
  });

  it("keeps the sandbox's reserved prefix as config.ts has it", () => {
    expect(appPath(`${RESERVED_PREFIX}x`)).toBeUndefined();
  });
});
