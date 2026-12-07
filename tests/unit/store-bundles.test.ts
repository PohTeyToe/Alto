// The App Store's public builds carry the signed file list (AUI-745), so the store's host serves them by range and
// Open downloads nothing (src/lib/hosted.ts). Each catalog app's newest build, outside the members-only folders, which
// its sandbox can't read and so still installs whole.
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { isStorePath } from "../../dashboard/store";
import { hex, parseHead, verifyHead } from "../../src/lib/swbn/range";

const ROOT = resolve(import.meta.dirname, "../..");
const catalog = (JSON.parse(readFileSync(join(ROOT, "public/apps/catalog.json"), "utf8")) as { apps: { id: string; feed: string; bundle: string }[] }).apps;
const publicApps = catalog.filter((a) => !isStorePath(`/apps/${a.bundle}`));

describe("App Store builds", () => {
  it("lists public apps", () => expect(publicApps.length).toBeGreaterThan(5));

  for (const app of publicApps) {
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
