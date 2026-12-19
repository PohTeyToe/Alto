// Documentation pages for Concepts (gallery/docs/) and API Reference (gallery/api/), as the gallery shows them: how
// they are found and made into HTML is doc-pages.ts, which Explore's docs use too.
import { useEffect, type ComponentType } from "react";
import { docPages, iconName, type DocAssets } from "./doc-pages.ts";
import { examples } from "./examples.ts";
import FileFormat, { FILE_FORMAT } from "./FileFormat.tsx";

export type DocSection = "concepts" | "examples" | "api";

export const SECTIONS: readonly { id: DocSection; label: string }[] = [
  { id: "concepts", label: "Concepts" },
  { id: "examples", label: "Examples" },
  { id: "api", label: "API Reference" },
];

export interface DocPage {
  slug: string;
  title: string;
  section: "concepts" | "api";
  /** Its folder in the sidebar ("Essays", "Frame Protocol"), or none for a top-level page. */
  group?: string;
  /** `section`: the id of the heading the route names, scrolled to. */
  Page: ComponentType<{ section?: string }>;
}

const conceptSources = import.meta.glob<string>("./docs/**/*.md", { query: "?raw", import: "default", eager: true });
const apiSources = import.meta.glob<string>("./api/**/*.md", { query: "?raw", import: "default", eager: true });
const diagrams = import.meta.glob<string>("./docs/*.svg", { query: "?raw", import: "default", eager: true });
const icons = import.meta.glob<string>("./icons/apps/*", { query: "?url", import: "default", eager: true });

/** The pages' diagrams and the dock's app icons, from this folder. */
const assets: DocAssets = {
  diagram: (name) => diagrams[`./docs/${name}.svg`],
  icon: (name) => ["svg", "png", "webp"].map((ext) => icons[`./icons/apps/${iconName(name)}.${ext}`]).find(Boolean),
};

/** Scrolls to the heading the route names, once the page is drawn. */
function useSection(section?: string) {
  useEffect(() => {
    if (section) document.getElementById(section)?.scrollIntoView();
  }, [section]);
}

function loadMarkdownPages(sources: Record<string, string>, prefix: string, section: "concepts" | "api"): { top: DocPage[]; grouped: DocPage[] } {
  const own = Object.fromEntries(Object.entries(sources).map(([path, text]) => [path.slice(prefix.length), text]));
  const { top, grouped } = docPages(own, assets);
  const page = ({ slug, title, group, html }: (typeof top)[number]): DocPage => ({
    slug,
    title,
    section,
    group,
    Page: ({ section: heading }) => {
      useSection(heading);
      return <article className="doc" dangerouslySetInnerHTML={{ __html: html }} />;
    },
  });
  return { top: top.map(page), grouped: grouped.map(page) };
}

const concepts = loadMarkdownPages(conceptSources, "./docs/", "concepts");
export const CONCEPTS: DocPage[] = [...concepts.top, ...concepts.grouped];

const api = loadMarkdownPages(apiSources, "./api/", "api");
export const API_DOCS: DocPage[] = [...api.top, { ...FILE_FORMAT, section: "api", Page: FileFormat }, ...api.grouped];

export const DOCS: DocPage[] = [...CONCEPTS, ...API_DOCS];

// A route names one page: no two docs pages, or a doc page and an example, share a slug.
const taken = new Set<string>(examples.map((e) => e.slug));
for (const d of DOCS) {
  if (taken.has(d.slug)) throw new Error(`docs: two pages have the slug ${d.slug}`);
  taken.add(d.slug);
}
