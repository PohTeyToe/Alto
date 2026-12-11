// The App Store's catalog (src/lib/catalog.ts, public/apps/catalog.json).
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parseCatalog } from "../../src/lib/catalog";
import { parseSignedBundle } from "../../src/lib/swbn/integrity";
import { readManifest } from "../../src/lib/swbn/manifest";
import { parseUpdateManifest, pickUpdate } from "../../src/lib/swbn/updates";

const BASE = "https://appos.assistant-ui.workers.dev/apps/catalog.json";
const DOCS = "did:web:simonfarshid.com:apps:docs";

describe("parseCatalog", () => {
  it("resolves URLs against the catalog", () => {
    const [app] = parseCatalog(
      { apps: [{ id: DOCS, name: "Docs", description: "Pages.", icon: "docs/icon.svg", publisher: "simonfarshid.com", feed: "docs/updates.json", bundle: "docs/docs.swbn" }] },
      BASE,
    );
    expect(app).toEqual({
      id: DOCS,
      name: "Docs",
      description: "Pages.",
      icon: "https://appos.assistant-ui.workers.dev/apps/docs/icon.svg",
      publisher: "simonfarshid.com",
      feed: "https://appos.assistant-ui.workers.dev/apps/docs/updates.json",
      bundle: "https://appos.assistant-ui.workers.dev/apps/docs/docs.swbn",
    });
  });

  it("skips entries without a valid DID, name or bundle, and repeats", () => {
    const apps = parseCatalog(
      {
        apps: [
          { id: "not-a-did", name: "Bad", bundle: "a.swbn" },
          { id: DOCS, bundle: "a.swbn" },
          { id: DOCS, name: "No bundle" },
          { id: DOCS, name: "Docs", bundle: "javascript:alert(1)" },
          { id: DOCS, name: "Docs", bundle: "docs.swbn" },
          { id: DOCS, name: "Again", bundle: "again.swbn" },
          null,
          "x",
        ],
      },
      BASE,
    );
    expect(apps.map((a) => a.name)).toEqual(["Docs"]);
    // Missing fields get defaults; a bad icon is dropped.
    expect(apps[0]).toMatchObject({ description: "", publisher: DOCS });
    expect(apps[0].icon).toBeUndefined();
  });

  it("throws on a file that is not a catalog", () => {
    expect(() => parseCatalog(null, BASE)).toThrow();
    expect(() => parseCatalog([], BASE)).toThrow();
    expect(() => parseCatalog({ apps: {} }, BASE)).toThrow();
  });
});

describe("public/apps/catalog.json", () => {
  const PUBLIC = resolve(import.meta.dirname, "../../public");
  const apps = parseCatalog(JSON.parse(readFileSync(resolve(PUBLIC, "apps/catalog.json"), "utf8")), BASE);
  const local = (url: string) => resolve(PUBLIC, new URL(url).pathname.slice(1));

  it("lists Docs, Draw, Riff, Markdown, Files, Lightbox, CodeStorage, Indexical, Board, Harvest, PR Summaries, Bakeoff, Switchboard, TraceHub, Tracelake, Mint and the examples gallery", () => {
    expect(apps.map((a) => a.name)).toEqual(["Docs", "Draw", "Riff", "Markdown", "Files", "Lightbox", "CodeStorage", "Indexical", "Board", "Harvest", "PR Summaries", "Bakeoff", "Switchboard", "TraceHub", "Tracelake", "Mint", "appOS examples"]);
  });

  // An app deployed with Mint lives there (docs/backend.md, Mint): its DID, feed and builds are its store's, and Mint
  // signs every build, so nothing of it is committed here.
  const MINT = /^did:web:appos\.assistant-ui\.workers\.dev:mint:([a-z0-9-]+):([a-z0-9-]+)$/;
  for (const app of apps.filter((a) => MINT.test(a.id))) {
    it(`${app.name}: a Mint app, its feed and build at its store`, () => {
      const [, store, name] = MINT.exec(app.id)!;
      expect(app.feed).toBe(`https://appos.assistant-ui.workers.dev/mint/${store}/${name}/updates.json`);
      expect(app.bundle.startsWith(`https://appos.assistant-ui.workers.dev/api/cloud/bundles/${encodeURIComponent(app.id)}/`)).toBe(true);
      expect(app.description.length).toBeGreaterThan(0);
    });
  }

  for (const app of apps.filter((a) => !MINT.test(a.id))) {
    it(`${app.name}: the bundle is signed as its DID and follows its feed`, () => {
      const signed = parseSignedBundle(new Uint8Array(readFileSync(local(app.bundle))));
      expect(signed.webBundleId).toBe(app.id);
      const manifest = readManifest(signed.bundle);
      // A store-only app's feed can be on app-os, the page's address: members fetch it there signed in (src/lib/updates.ts).
      expect([app.feed, app.feed!.replace("://appos.", "://app-os.")]).toContain(manifest.update);
      expect(app.icon && existsSync(local(app.icon))).toBe(true);
      // The bundle is the feed's newest build, so adding never starts behind.
      const feed = parseUpdateManifest(JSON.parse(readFileSync(local(app.feed!), "utf8")), app.feed!);
      const newest = pickUpdate(feed, undefined)!;
      expect(readFileSync(local(app.bundle)).equals(readFileSync(local(newest.src)))).toBe(true);
      expect(app.description.length).toBeGreaterThan(0);
    });
  }
});
