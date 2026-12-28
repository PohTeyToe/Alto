// The guides, API reference and sandbox specification. Explore reads the same Markdown.
import { lazy, useEffect, type ComponentType } from "react";
import { apiPagePath, guides, iconName, mapPages, render, type DocAssets } from "./doc-pages.ts";
import { ArticleBody } from "./Article.tsx";
import { examples } from "./examples.ts";
import { projectUrl, starters } from "./published.ts";
import { REFERENCE_SLUG, ReferencePage } from "./Reference.tsx";

export type DocSection = "concepts" | "examples" | "api" | "spec";

export const SECTIONS: readonly { id: DocSection; label: string }[] = [
  { id: "concepts", label: "Guides" },
  { id: "examples", label: "Examples" },
  { id: "api", label: "API reference" },
  { id: "spec", label: "Specification" },
];

export interface DocPage {
  slug: string;
  title: string;
  section: Exclude<DocSection, "examples">;
  /** Its folder in the sidebar ("Essays"), or none for a top-level page. */
  group?: string;
  /** `section`: the id of the heading the route names, scrolled to. */
  Page: ComponentType<{ section?: string }>;
}

interface Article {
  title: string;
  read: () => Promise<string>;
}

const conceptSources = import.meta.glob<Article>("./docs/**/*.md", { query: "?article", import: "default", eager: true });
const apiSources = import.meta.glob<Article>(["./api/*/*.md", "./api/frame-protocol.md"], { query: "?article", import: "default", eager: true });
const screens = import.meta.glob<string>("./docs/screens/*.png", { query: "?url", import: "default", eager: true });
const diagrams = import.meta.glob<string>("./docs/*.svg", { query: "?raw", import: "default", eager: true });
const icons = import.meta.glob<string>("./icons/apps/*", { query: "?url", import: "default", eager: true });

/** The pages' diagrams and the dock's app icons, from this folder. */
const assets: DocAssets = {
  screen: (name) => {
    const src = screens[`./docs/screens/${name}`];
    return src ? { src } : undefined;
  },
  diagram: (name) => diagrams[`./docs/${name}.svg`],
  icon: (name) => ["svg", "png", "webp"].map((ext) => icons[`./icons/apps/${iconName(name)}.${ext}`]).find(Boolean),
};

/** Scrolls to the heading the route names, once the page is drawn. */
function useSection(section?: string) {
  useEffect(() => {
    if (section) document.getElementById(section)?.scrollIntoView();
  }, [section]);
}

function loadMarkdownPages(sources: Record<string, Article>, prefix: string, section: "concepts" | "api"): DocPage[] {
  const own = Object.fromEntries(Object.entries(sources).map(([path, text]) => {
    const file = path.slice(prefix.length);
    return [section === "api" ? apiPagePath(file) : file, text];
  }));
  const docs = mapPages(own, (article, slugs, file) => ({
    title: article.title,
    load: async () => render(await article.read(), slugs, file, assets),
  }));
  const page = ({ slug, title, group, load }: (typeof docs.top)[number]): DocPage => ({
    slug,
    title,
    section,
    group,
    Page: lazy(async () => {
      const html = await load();
      function Page({ section: heading }: { section?: string }) {
        useSection(heading);
        return (
          <article className="doc">
            {starters.some((id) => id === slug) && (
              <p><a href={`https://alto-os.com${projectUrl(slug)}`}>Download project</a></p>
            )}
            <ArticleBody html={html} />
          </article>
        );
      }
      return { default: Page };
    }),
  });
  if (section === "api") return docs.grouped.map(page);
  return [...guides(docs), ...docs.grouped.filter((p) => p.file.startsWith("02-essays/"))].map(page);
}

export const CONCEPTS = loadMarkdownPages(conceptSources, "./docs/", "concepts");
export const API = loadMarkdownPages(apiSources, "./api/", "api");

export const REFERENCE_DOC: DocPage = {
  slug: REFERENCE_SLUG,
  title: "Specification",
  section: "spec",
  Page: ReferencePage,
};

export const DOCS: DocPage[] = [...CONCEPTS, ...API, REFERENCE_DOC];

// A route names one page: no two docs pages, or a doc page and an example, share a slug.
const taken = new Set<string>(examples.map((e) => e.slug));
for (const d of DOCS) {
  if (taken.has(d.slug)) throw new Error(`docs: two pages have the slug ${d.slug}`);
  taken.add(d.slug);
}
