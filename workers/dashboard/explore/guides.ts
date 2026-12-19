// The docs for the explore page, as the module "virtual:docs": the examples gallery's own three sections (apps/examples,
// gallery/Docs.tsx), made into HTML when the page is built.
//   concepts  the Markdown pages directly in gallery/docs (<nn>-<slug>.md, not its essays)
//   api       gallery/api: its pages and its folders' pages ([<nn>-<folder>/]<nn>-<slug>.md), without the Sources line
//             each opens with (the repository's files, for whoever checks the page against them)
//   examples  each example's README.md (examples/<nn>-<area>/<nn>-<slug>/), up to its Notes (how the example was made)
// Each is { slug, category, group (an api page's folder or an example's area, as a title), title, summary (its first
// paragraph), minutes (to read, at 220 words a minute), html (without its title) }. The gallery keeps slugs apart.
// How the gallery's pages are found and made into HTML is the gallery's (gallery/doc-pages.ts): this calls it with the
// files, and changes only the links this site follows (pages() below). Don't rebuild any of it here.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import type { Plugin } from "vite";
import { docPages, iconName, readme, render, type DocAssets, type DocHtml } from "../../../apps/examples/gallery/doc-pages.ts";

const gallery = join(import.meta.dirname, "../../../apps/examples/gallery");
const examples = join(gallery, "../examples");
const ID = "virtual:docs";
const NUMBERED = /^\d+-([\w-]+)$/;

const plain = (html: string) => html.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
/** The numbered names in a folder, in order. */
const numbered = (folder: string, name: RegExp) => readdirSync(folder).filter((f) => name.test(f)).sort();

/** Every Markdown file under `root`, by its path there, with its text. */
function markdownIn(root: string, read: (file: string) => string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (dir: string) => {
    for (const name of readdirSync(dir).sort()) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (name.endsWith(".md")) out[relative(root, path)] = read(path);
    }
  };
  walk(root);
  return out;
}

/** The gallery's diagrams, and its app icons as data: URLs (this site doesn't serve the gallery's files). */
const assets: DocAssets = {
  diagram: (name) => {
    const file = join(gallery, "docs", `${name}.svg`);
    return existsSync(file) ? readFileSync(file, "utf8") : undefined;
  },
  icon: (name) => {
    const type = { svg: "image/svg+xml", png: "image/png", webp: "image/webp" } as const;
    for (const ext of ["svg", "png", "webp"] as const) {
      const file = join(gallery, "icons/apps", `${iconName(name)}.${ext}`);
      if (existsSync(file)) return `data:${type[ext]};base64,${readFileSync(file).toString("base64")}`;
    }
    return undefined;
  },
};

type Page = { slug: string; category: "concepts" | "api" | "examples"; group?: string; title: string; html: string };

/**
 * The pages, as the gallery makes them (doc-pages.ts), and only the links this site follows changed: one to another of
 * these pages (the gallery's #/<slug>) opens it here (data-doc), one to a heading of the same page goes to it, one to
 * the web opens a new tab, and one to anything else (a file of an example's code) is left as its words.
 */
function pages(read: (file: string) => string): Page[] {
  // The api pages open with a Sources line (the repository's files, for whoever checks the page against them).
  const api = docPages(markdownIn(join(gallery, "api"), (f) => read(f).replace(/^> \*\*Sources:\*\*.*\n(?:>.*\n)*/m, "")), assets);
  const page = (category: Page["category"]) => (p: DocHtml): Page => ({ slug: p.slug, category, ...(p.group && { group: p.group }), title: p.title, html: p.html });
  const all: Page[] = [
    ...docPages(markdownIn(join(gallery, "docs"), read), assets).top.map(page("concepts")),
    ...api.top.map(page("api")),
    ...api.grouped.map(page("api")),
    ...numbered(examples, NUMBERED).flatMap((area) => {
      const group = readme(read(join(examples, area, "README.md"))).title;
      return numbered(join(examples, area), NUMBERED)
        .filter((example) => existsSync(join(examples, area, example, "README.md")))
        .map((example): Page => {
          const slug = NUMBERED.exec(example)![1]!;
          const { title, body } = readme(read(join(examples, area, example, "README.md")));
          return { slug, category: "examples", group, title, html: render(body, new Map([["README.md", slug]]), "README.md", assets) };
        });
    }),
  ];
  const here = new Set(all.map((p) => p.slug));
  return all.map((p) => ({
    ...p,
    html: p.html.replace(/^<h1>[\s\S]*?<\/h1>\n?/, "").replace(/<a href="([^"]*)"([^>]*)>([\s\S]*?)<\/a>/g, (whole, href: string, rest: string, text: string) => {
      const route = /^#\/([\w-]+)(?:\/([\w-]+))?$/.exec(href);
      if (route) {
        if (route[1] === p.slug) return route[2] ? `<a href="#${route[2]}"${rest}>${text}</a>` : text;
        return here.has(route[1]) ? `<a href="#${route[1]}" data-doc="${route[1]}"${rest}>${text}</a>` : text;
      }
      return /^https:\/\//.test(href) ? `<a href="${href}"${rest} target="_blank" rel="noopener">${text}</a>` : text;
    }),
  }));
}

export function docs(): Plugin {
  return {
    name: "alto-explore-docs",
    resolveId: (id) => (id === ID ? "\0" + ID : undefined),
    load(id) {
      if (id !== "\0" + ID) return;
      // Each page's file, not its folder: Vite takes a watched path for an import of the module.
      const read = (file: string) => {
        this.addWatchFile(file);
        return readFileSync(file, "utf8");
      };
      const all = pages(read).map((p) => ({ ...p, summary: plain(/<p>([\s\S]*?)<\/p>/.exec(p.html)?.[1] ?? ""), minutes: Math.max(1, Math.round(plain(p.html).split(/\s+/).length / 220)) }));
      return `export default ${JSON.stringify(all)};\n`;
    },
  };
}
