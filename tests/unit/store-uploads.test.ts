// App Store uploads in the dashboard (dashboard/store-uploads.ts): which paths are a catalog app's feed or bundle,
// the feed with uploaded builds added, and members-only apps' builds listed by hash.
import { describe, expect, it } from "vitest";
import { bundleSrc, catalogFile, committedSrc, feedPath, servedFeed, topBuild, withUploads } from "../../dashboard/store-uploads.ts";

const BOARD = "did:web:assistant-ui.com:apps:board";
const hash = (c: string) => c.repeat(128);

describe("catalog paths", () => {
  it("finds an app's feed and bundle by path, as the static assets resolve it", () => {
    expect(catalogFile("/apps/board/did-web/updates.json")).toEqual({ did: BOARD, kind: "feed" });
    expect(catalogFile("/apps/Board/did-web//board.swbn")).toEqual({ did: BOARD, kind: "bundle" });
    expect(catalogFile("/apps/board/did-web/board-0.0.298-298.swbn")).toBeUndefined();
    expect(catalogFile("/apps/catalog.json")).toBeUndefined();
    expect(feedPath(BOARD)).toBe("/apps/board/did-web/updates.json");
    expect(feedPath("did:web:example.com:apps:other")).toBeUndefined();
  });
});

describe("withUploads", () => {
  const committed = {
    versions: [
      { version: "0.0.298", build: 298, src: "board-0.0.298-298.swbn", hash: hash("a") },
      { version: "0.0.297", build: 297, src: "board-0.0.297-297.swbn", hash: hash("b") },
    ],
  };

  it("lists uploads first, newest build first, by hash from the cloud", () => {
    const feed = withUploads(committed, [{ version: "0.0.300", build: 300, hash: hash("d") }, { version: "0.0.299", build: 299, hash: hash("c") }], BOARD);
    expect(feed.versions.map((v) => v.build)).toEqual([300, 299, 298, 297]);
    expect(feed.versions[0]).toEqual({ version: "0.0.300", build: 300, src: bundleSrc(BOARD, hash("d")), hash: hash("d") });
    expect(bundleSrc(BOARD, hash("d"))).toBe(`/api/cloud/bundles/did%3Aweb%3Aassistant-ui.com%3Aapps%3Aboard/${hash("d")}`);
    expect(topBuild(feed)).toBe(300);
  });

  it("an upload replaces the committed entry of its build; a committed build above the uploads stays first", () => {
    const feed = withUploads(committed, [{ version: "0.0.297", build: 297, hash: hash("b") }], BOARD);
    expect(feed.versions.map((v) => [v.build, v.src])).toEqual([
      [298, "board-0.0.298-298.swbn"],
      [297, bundleSrc(BOARD, hash("b"))],
    ]);
  });

  it("no uploads is the committed feed as it is", () => {
    expect(withUploads(committed, [], BOARD)).toBe(committed);
    expect(topBuild(committed)).toBe(298);
    expect(topBuild({ versions: [] })).toBe(0);
    expect(topBuild({ versions: [{ build: "9" }] })).toBe(0);
  });
});

describe("servedFeed", () => {
  const RIFF = "did:key:z6MkvtRyWNF8kyho8pikh4n4vaAnPxyFMHjymGKNYgdYjXFx";
  const committed = {
    versions: [
      { version: "0.0.6", build: 6, src: "riff-0.0.6-6.swbn", hash: hash("a") },
      { version: "0.0.5", build: 5, src: "riff-0.0.5-5.swbn" },
    ],
  };

  it("a members-only app's feed lists each build at its public address by hash", () => {
    expect(servedFeed(committed, RIFF, "/apps/riff/updates.json").versions).toEqual([
      { version: "0.0.6", build: 6, src: bundleSrc(RIFF, hash("a")), hash: hash("a") },
      // No hash, no address by hash: its file, which members still read.
      { version: "0.0.5", build: 5, src: "riff-0.0.5-5.swbn" },
    ]);
    expect(servedFeed(committed, RIFF, "/apps/Riff//updates.json").versions[0]!.src).toBe(bundleSrc(RIFF, hash("a")));
  });

  it("a public app's feed is as committed", () => {
    expect(servedFeed(committed, "did:web:simonfarshid.com:apps:docs", "/apps/docs/updates.json")).toBe(committed);
  });

  it("committedSrc finds a build's file by hash, only in the feed's folder", () => {
    expect(committedSrc(committed, hash("a"))).toBe("riff-0.0.6-6.swbn");
    expect(committedSrc(committed, hash("b"))).toBeUndefined();
    for (const src of ["/apps/docs/docs.swbn", "https://example.com/x.swbn", "../docs/docs.swbn", "//example.com/x.swbn"]) {
      expect(committedSrc({ versions: [{ src, hash: hash("c") }] }, hash("c")), src).toBeUndefined();
    }
  });
});
