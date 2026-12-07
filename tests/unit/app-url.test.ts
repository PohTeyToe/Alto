// An open file's URL carries the page its app is on (src/lib/app-url.ts): the page's path goes into the shell's URL,
// and a URL gives the same path back for the launch (a reload, a copied link). Both ways the path is untrusted.
import { describe, expect, it } from "vitest";
import { appPathIn, appUrl, cleanAppPath, withParam } from "../../src/lib/app-url";

/** The app's page as the shell's URL gives it back: what a reload or a copied link launches on. */
const restored = (url: string) => {
  const u = new URL(url, "https://appos.example");
  return appPathIn(u.pathname, u.search, u.hash);
};

describe("an app's page in the shell's URL", () => {
  it("follows the file's URL, and the app's root is the file's own URL", () => {
    expect(appUrl("g1", "/runs/3")).toBe("/apps/g1/runs/3");
    expect(appUrl("g1", "/runs/3/output?tab=files#top")).toBe("/apps/g1/runs/3/output?tab=files#top");
    expect(appUrl("g1", "/")).toBe("/apps/g1");
    expect(appUrl("g1", "/?q=a%20b")).toBe("/apps/g1?q=a%20b");
  });

  it("gives the same page back from the URL, so a reload lands on it", () => {
    for (const path of ["/runs/3", "/runs/3/output", "/b/x?p=2", "/?q=a%20b", "/#/runs/3", "/caf%C3%A9/a%2Fb"]) {
      expect(restored(appUrl("g1", path))).toBe(path);
    }
  });

  it("reads the file's URL alone as no page: the app opens where it opens", () => {
    expect(restored("/apps/g1")).toBeUndefined();
    expect(restored("/apps/g1?side=g2")).toBeUndefined();
    expect(restored("/apps/g1/")).toBe("/");
    expect(restored("/")).toBeUndefined();
    expect(restored("/settings")).toBeUndefined();
    expect(restored("/simon/notes/todo")).toBeUndefined();
  });

  it("keeps the shell's side window param its own, and the app's params as they were", () => {
    expect(appUrl("g1", "/runs/3?q=a+b&x=%20", "g2")).toBe("/apps/g1/runs/3?q=a+b&x=%20&side=g2");
    expect(restored("/apps/g1/runs/3?q=a+b&side=g2&x=%20")).toBe("/runs/3?q=a+b&x=%20");
    expect(restored("/apps/g1/runs/3?side=g2")).toBe("/runs/3");
    expect(withParam("?side=a&b=1", "side", "c")).toBe("?b=1&side=c");
    expect(withParam("?side=a", "side", undefined)).toBe("");
    expect(withParam("", "side", "a b")).toBe("?side=a%20b");
  });
});

describe("the path an app reports, or a URL names", () => {
  // The check itself is the sandbox's (sandbox/src/app-path.ts, tests/unit/app-path.test.ts); here, that the shell's
  // URL goes through it both ways.
  it("is a path on the app's own origin, or nothing", () => {
    for (const bad of ["//evil.example/x", "/\\evil.example/x", "https://evil.example/", "javascript:alert(1)", "/__appos/boot.html", `/${"a".repeat(2048)}`]) {
      expect(cleanAppPath(bad), bad).toBeUndefined();
    }
    expect(cleanAppPath("/a/../b c")).toBe("/b%20c");
    expect(restored("/apps/g1//evil.example/x")).toBeUndefined();
    expect(restored("/apps/g1/__appos/boot.html")).toBeUndefined();
    expect(restored("/apps/g1/%2F%2Fevil.example")).toBe("/%2F%2Fevil.example");
    expect(restored("/apps/g1/../../settings")).toBeUndefined();
  });

  it("drops appOS's launch fragments, which can hold a link's key", () => {
    expect(cleanAppPath("/#appos-actor=lw_1&k=secretsecretsecret")).toBe("/");
    expect(cleanAppPath("/runs?a=1#appos-data=abc")).toBe("/runs?a=1");
    expect(cleanAppPath("/runs#apposx")).toBe("/runs#apposx");
    expect(restored("/apps/g1/runs#appos-actor=lw_1&k=secretsecretsecret")).toBe("/runs");
  });
});
