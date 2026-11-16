import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const { parseFeed, isNewer, compareVersions, bundleOf } = require("../../apps/desktop/update.cjs");

const FEED = "https://mac-mini.example.ts.net:10063/latest.json";
const SHA = "a".repeat(64);

describe("desktop update: versions", () => {
  it("compares dotted versions numerically", () => {
    expect(compareVersions("0.0.1", "0.0.1")).toBe(0);
    expect(compareVersions("0.0.10", "0.0.9")).toBe(1);
    expect(compareVersions("0.1", "0.0.9")).toBe(1);
    expect(compareVersions("1.0", "1.0.0")).toBe(0);
    expect(compareVersions("0.0.1", "0.0.2")).toBe(-1);
  });

  it("is newer on a higher build, or a higher version", () => {
    const cur = { version: "0.0.1", build: 5 };
    expect(isNewer({ version: "0.0.1", build: 6 }, cur)).toBe(true);
    expect(isNewer({ version: "0.0.1", build: 5 }, cur)).toBe(false);
    expect(isNewer({ version: "0.0.1", build: 4 }, cur)).toBe(false);
    expect(isNewer({ version: "0.0.2", build: 1 }, cur)).toBe(true);
    expect(isNewer({ version: "0.0.0", build: 99 }, cur)).toBe(false);
    expect(isNewer({ version: "0.0.1", build: 1 }, { version: "0.0.1", build: 0 })).toBe(true);
  });
});

describe("desktop update: feed", () => {
  it("parses a feed and resolves a relative url", () => {
    const f = parseFeed(JSON.stringify({ version: "0.0.1", build: 3, url: "appOS-Desktop-0.0.1-b3.zip", sha256: SHA.toUpperCase(), notes: "hi" }), FEED);
    expect(f).toEqual({ version: "0.0.1", build: 3, url: "https://mac-mini.example.ts.net:10063/appOS-Desktop-0.0.1-b3.zip", sha256: SHA, notes: "hi" });
  });

  it("keeps absolute urls and defaults notes", () => {
    const f = parseFeed({ version: "0.0.1", build: 1, url: "http://127.0.0.1:9/x.zip", sha256: SHA }, FEED);
    expect(f.url).toBe("http://127.0.0.1:9/x.zip");
    expect(f.notes).toBe("");
  });

  it("rejects bad feeds", () => {
    const ok = { version: "0.0.1", build: 1, url: "x.zip", sha256: SHA };
    expect(() => parseFeed("not json", FEED)).toThrow();
    expect(() => parseFeed("null", FEED)).toThrow();
    expect(() => parseFeed({ ...ok, build: "2" }, FEED)).toThrow(/build/);
    expect(() => parseFeed({ ...ok, build: 1.5 }, FEED)).toThrow(/build/);
    expect(() => parseFeed({ ...ok, build: 0 }, FEED)).toThrow(/build/);
    expect(() => parseFeed({ ...ok, version: "" }, FEED)).toThrow(/version/);
    expect(() => parseFeed({ ...ok, sha256: "abc" }, FEED)).toThrow(/sha256/);
    expect(() => parseFeed({ ...ok, url: "file:///etc/passwd" }, FEED)).toThrow(/url/);
    expect(() => parseFeed({ ...ok, url: "" }, FEED)).toThrow(/url/);
  });
});

describe("desktop update: bundle", () => {
  it("finds the .app from the executable", () => {
    expect(bundleOf("/Users/x/Applications/appOS Desktop.app/Contents/MacOS/appOS Desktop")).toBe("/Users/x/Applications/appOS Desktop.app");
    expect(bundleOf("/opt/electron/electron")).toBeNull();
  });
});
