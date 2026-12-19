// Documentation pages for Concepts (gallery/docs/) and API Reference (gallery/api/). Each page is
// [<nn>-<folder>/]<nn>-<slug>.md: the numbers order folders and pages, the slug is its route (#/<slug>), and its first
// "# " line is its title. Relative links between pages in the same section ([Boot](02-frame-protocol-boot.md#ready))
// and heading links (#<id>) rewrite to hash routes; a broken .md link fails the build. `<!-- diagram:<name> -->` puts
// gallery/docs/<name>.svg there. A ```dock block is a row of app icons from gallery/icons/apps/.
import { Marked } from "marked";
import { useEffect, type ComponentType } from "react";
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

const PAGE_FILE = /^(?:([\w-]+)\/)?\d+-([\w-]+)\.md$/;
const LINK = /^((?:\.\.\/)?(?:[\w-]+\/)?\d+-[\w-]+\.md)(?:#([\w-]+))?$/;
const ACRONYMS: Record<string, string> = { api: "API", sdk: "SDK", cli: "CLI" };

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** A heading's id: its text, lowercased, with runs of anything else as one hyphen. */
const headingId = (text: string) =>
  text
    .toLowerCase()
    .replace(/<[^>]+>/g, "")
    .replace(/&[a-z#0-9]+;/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

/** An app's icon: `VS Code` is icons/apps/vs-code.svg (or .png, .webp). */
function appIcon(name: string): string | undefined {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return ["svg", "png", "webp"].map((ext) => icons[`./icons/apps/${base}.${ext}`]).find(Boolean);
}

/** A ```dock block. On a phone it wraps into even rows of at most 5: 6 apps are 3 + 3, 9 are 5 + 4. */
function dock(label: string, text: string): string {
  const apps = text.split("\n").map((l) => l.trim()).filter(Boolean);
  const cols = Math.ceil(apps.length / Math.ceil(apps.length / 5));
  const items = apps.map((name) => {
    const src = appIcon(name);
    const tile = src
      ? `<img src="${escape(src)}" alt="" draggable="false">`
      : `<span class="dock-letter" aria-hidden="true">${escape(name.charAt(0).toUpperCase())}</span>`;
    return `<li>${tile}<span>${escape(name)}</span></li>`;
  });
  return (
    `<figure class="dock">` +
    (label ? `<figcaption>${escape(label)}</figcaption>` : "") +
    `<ul style="--cols:${cols}">${items.join("")}</ul></figure>\n`
  );
}

/** A path relative to `file` inside its docs root. */
function resolvePath(file: string, href: string): string {
  const parts = [...file.split("/").slice(0, -1), ...href.split("/")];
  const out: string[] = [];
  for (const p of parts) p === ".." ? out.pop() : out.push(p);
  return out.join("/");
}

/** One Markdown page's HTML. `slugs`: each page's path to its slug. Code blocks are plain, but for ```dock. */
export function render(source: string, slugs: ReadonlyMap<string, string>, file: string): string {
  const self = slugs.get(file)!;
  const md = new Marked({
    gfm: true,
    walkTokens(token) {
      if (token.type !== "link" || /^[a-z]+:/.test(token.href)) return;
      if (token.href.startsWith("#") && !token.href.startsWith("#/")) {
        token.href = `#/${self}/${token.href.slice(1)}`;
        return;
      }
      if (!token.href.includes(".md")) return;
      const m = LINK.exec(token.href);
      const slug = m && slugs.get(resolvePath(file, m[1]));
      if (!slug) throw new Error(`docs: ${file} links to ${token.href}, which is no page`);
      token.href = `#/${slug}${m[2] ? `/${m[2]}` : ""}`;
    },
    renderer: {
      code({ text, lang }) {
        const m = /^dock(?:\s+(.*))?$/.exec(lang?.trim() ?? "");
        if (m) return dock(m[1]?.trim() ?? "", text);
        return `<pre class="doc-code"><code>${escape(text)}</code></pre>\n`;
      },
      heading({ tokens, depth }) {
        const inner = this.parser.parseInline(tokens);
        return depth === 1 ? `<h1>${inner}</h1>\n` : `<h${depth} id="${headingId(inner)}">${inner}</h${depth}>\n`;
      },
    },
  });
  return (md.parse(source) as string)
    .replace(/<table>/g, '<div class="doc-table"><table>')
    .replace(/<\/table>/g, "</table></div>")
    .replace(/<!-- diagram:([\w-]+) -->/g, (_, name: string) => {
      const svg = diagrams[`./docs/${name}.svg`];
      if (!svg) throw new Error(`docs: ${file} has no diagram ${name}`);
      return `<figure class="diagram">${svg}</figure>`;
    });
}

/** Scrolls to the heading the route names, once the page is drawn. */
function useSection(section?: string) {
  useEffect(() => {
    if (section) document.getElementById(section)?.scrollIntoView();
  }, [section]);
}

/** A folder's title: "02-essays" → "Essays", "01-frame-protocol" → "Frame Protocol". */
const groupTitle = (folder: string) =>
  folder
    .replace(/^\d+-/, "")
    .split("-")
    .map((w) => ACRONYMS[w] ?? w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");

function loadMarkdownPages(
  sources: Record<string, string>,
  prefix: string,
  section: "concepts" | "api",
): { top: DocPage[]; grouped: DocPage[] } {
  const files = Object.keys(sources)
    .map((path) => path.slice(prefix.length))
    .sort((a, b) => Number(a.includes("/")) - Number(b.includes("/")) || a.localeCompare(b));
  const slugs = new Map(
    files.map((f) => {
      const m = PAGE_FILE.exec(f);
      if (!m) throw new Error(`docs: ${f} is not named [<folder>/]<nn>-<slug>.md`);
      return [f, m[2]] as const;
    }),
  );
  const pages = files.map((f): DocPage => {
    const source = sources[`${prefix}${f}`];
    const title = /^# (.+)$/m.exec(source)?.[1];
    if (!title) throw new Error(`docs: ${f} has no "# " title`);
    const html = render(source, slugs, f);
    const folder = PAGE_FILE.exec(f)![1];
    return {
      slug: slugs.get(f)!,
      title,
      section,
      group: folder && groupTitle(folder),
      Page: ({ section: heading }) => {
        useSection(heading);
        return <article className="doc" dangerouslySetInnerHTML={{ __html: html }} />;
      },
    };
  });
  return { top: pages.filter((p) => !p.group), grouped: pages.filter((p) => p.group) };
}

const concepts = loadMarkdownPages(conceptSources, "./docs/", "concepts");
export const CONCEPTS: DocPage[] = [...concepts.top, { ...FILE_FORMAT, section: "concepts", Page: FileFormat }, ...concepts.grouped];

const api = loadMarkdownPages(apiSources, "./api/", "api");
export const API_DOCS: DocPage[] = [...api.top, ...api.grouped];

export const DOCS: DocPage[] = [...CONCEPTS, ...API_DOCS];

// A route names one page: no two docs pages, or a doc page and an example, share a slug.
const taken = new Set<string>(examples.map((e) => e.slug));
for (const d of DOCS) {
  if (taken.has(d.slug)) throw new Error(`docs: two pages have the slug ${d.slug}`);
  taken.add(d.slug);
}
