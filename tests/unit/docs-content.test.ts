import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { resolveRoute } from "../../apps/docs/src/route.ts";
import { groupTitle, loadPages, redirectsFor, renderPage, slugOf } from "../../apps/docs/vite.config.ts";

// The Docs app's content/: folders are sidebar sections, slugs carry the
// folder, and links from before the move still land on the page.

let dir: string | undefined;
afterEach(() => dir && rmSync(dir, { recursive: true, force: true }));

function content(files: Record<string, string>) {
  dir = mkdtempSync(join(tmpdir(), "appos-docs-content-"));
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(join(dir, name, ".."), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
  return dir;
}

describe("slugs and sections", () => {
  it("drops the ordering numbers from files and folders", () => {
    expect(slugOf("01-app-files.md")).toBe("app-files");
    expect(slugOf("01-spec/02-signing.md")).toBe("spec/signing");
    expect(groupTitle("02-essays")).toBe("Essays");
    expect(groupTitle("03-getting-started")).toBe("Getting started");
  });

  it("orders top-level pages and folders by name, each folder a section", () => {
    const pages = loadPages(
      content({
        "00-intro.md": "# Intro\n",
        "02-essays/01-files.md": "# Files over services\n",
        "01-spec/02-signing.md": "# Signing\n",
        "01-spec/01-app-files.md": "# App files\n",
      }),
    );
    expect(pages.map((p) => [p.slug, p.title, p.group])).toEqual([
      ["intro", "Intro", null],
      ["spec/app-files", "App files", "Spec"],
      ["spec/signing", "Signing", "Spec"],
      ["essays/files", "Files over services", "Essays"],
    ]);
  });

  it("resolves links relative to the page's folder", () => {
    const page = renderPage(
      "02-essays/01-files.md",
      "# Files\n\n[a](../01-spec/02-signing.md#keys) [b](02-other.md) [c](https://example.com/x.md)\n",
    );
    expect(page.html).toContain('href="#/spec/signing/keys"');
    expect(page.html).toContain('href="#/essays/other"');
    expect(page.html).toContain('href="https://example.com/x.md"');
    expect(renderPage("01-spec/01-a.md", "[u](03-updates.md#version-and-build)").html).toContain(
      'href="#/spec/updates/version-and-build"',
    );
  });

  it("fails the build on a link to a page that isn't there", () => {
    expect(() => loadPages(content({ "01-spec/01-a.md": "# A\n\n[gone](02-gone.md)\n" }))).toThrow(/spec\/gone/);
  });

  it("loads the real content: every page has a title and a section", () => {
    const pages = loadPages();
    expect(new Set(pages.map((p) => p.group))).toEqual(new Set(["Spec", "Essays"]));
    expect(pages.find((p) => p.slug === "essays/lowering-the-cost-of-hosting-apps")?.title).toBe("Lowering the cost of hosting apps");
    expect(pages[0].slug).toBe("spec/app-files");
  });
});

describe("routes", () => {
  const pages = [{ slug: "intro" }, { slug: "spec/app-files" }, { slug: "spec/signing" }, { slug: "essays/files" }];
  const redirects = redirectsFor(
    pages.map((p) => ({ ...p, title: "", group: null, html: "", sections: [] })),
  );

  it("maps old flat slugs to the moved pages", () => {
    expect(redirects).toEqual({ "app-files": "spec/app-files", signing: "spec/signing", files: "essays/files" });
    // Ambiguous names and names that are pages or sections get no redirect.
    const r = redirectsFor(
      ["a/x", "b/x", "spec/spec", "intro/y", "intro"].map((slug) => ({ slug, title: "", group: null, html: "", sections: [] })),
    );
    expect(r).toEqual({ y: "intro/y" });
  });

  it("finds the page and heading", () => {
    expect(resolveRoute("#/spec/signing/keys", pages, redirects)).toEqual({ index: 2, section: "keys" });
    expect(resolveRoute("#/spec/signing", pages, redirects)).toEqual({ index: 2, section: "" });
    expect(resolveRoute("#/intro/why", pages, redirects)).toEqual({ index: 0, section: "why" });
    expect(resolveRoute("#/essays", pages, redirects)).toEqual({ index: 3, section: "" });
    expect(resolveRoute("", pages, redirects)).toEqual({ index: 0, section: "" });
    expect(resolveRoute("#/nope", pages, redirects)).toEqual({ index: 0, section: "" });
  });

  it("redirects old links, keeping the heading", () => {
    expect(resolveRoute("#/signing/keys", pages, redirects)).toEqual({
      index: 2,
      section: "keys",
      redirect: "#/spec/signing/keys",
    });
    expect(resolveRoute("#/app-files", pages, redirects)).toEqual({ index: 1, section: "", redirect: "#/spec/app-files" });
    expect(resolveRoute("#/constructor", pages, redirects).redirect).toBeUndefined();
  });
});
