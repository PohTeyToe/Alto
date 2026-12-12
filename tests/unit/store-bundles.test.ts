// The App Store's builds carry the signed file list (AUI-745), so the store's host serves them by range and Open
// downloads nothing (src/lib/hosted.ts): each catalog app's newest committed build. Members-only apps' too, whose
// feeds list them by hash (dashboard/store-uploads.ts servedFeed).
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { hex, parseHead, verifyHead } from "../../src/lib/swbn/range";

const ROOT = resolve(import.meta.dirname, "../..");
const catalog = (JSON.parse(readFileSync(join(ROOT, "public/apps/catalog.json"), "utf8")) as { apps: { id: string; feed: string; bundle: string }[] }).apps;

describe("App Store builds", () => {
  it("lists the apps", () => expect(catalog.length).toBeGreaterThan(10));

  // A Mint app's feed and builds are its store's, not committed here (tests/unit/catalog.test.ts).
  for (const app of catalog.filter((a) => !/^https?:/.test(a.feed))) {
    it(`${app.bundle}: its newest build is signed with its file list`, async () => {
      const feed = JSON.parse(readFileSync(join(ROOT, "public/apps", app.feed), "utf8")) as { versions: { build?: number; src: string; hash?: string }[] };
      const newest = [...feed.versions].sort((a, b) => (b.build ?? 0) - (a.build ?? 0))[0]!;
      const dir = join(ROOT, "public/apps", app.feed, "..");
      const head = parseHead(new Uint8Array(readFileSync(join(dir, newest.src))));
      await verifyHead(head);
      expect(head.signed.webBundleId).toBe(app.id);
      if (newest.hash) expect(hex(head.list.wbn)).toBe(newest.hash);
      expect(head.list.build).toBe(newest.build);
    });
  }
});
