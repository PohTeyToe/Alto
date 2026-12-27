// The gallery's docs: how its pages are found among their files and made into HTML. Concepts are gallery/docs/ and API
// Reference gallery/api/, each page [<nn>-<folder>/]<nn>-<slug>.md: the numbers order folders and pages, the slug is
// its route (#/<slug>), its folder its group in the sidebar, and its first "# " line its title. Relative links between
// pages ([Boot](02-frame-protocol-boot.md#ready)) and heading links (#<id>) become routes (#/<slug>[/<id>]); a broken
// .md link fails the build. Headings get ids (doc-names.ts headingId). `<!-- diagram:<name> -->` puts gallery/docs/
// <name>.svg there, and a ```dock block is a row of app icons from gallery/icons/apps/.
//
// The gallery owns this: its page (Docs.tsx) and Explore's docs (workers/dashboard/explore/guides.ts) both call it,
// with the files' text and their diagrams and icons. Plain: no import.meta.glob, so Node runs it too.
import { Marked } from "marked";
import { PAGE_FILE, headingId } from "./doc-names.ts";

/** Assets come from the build that displays the page, either the gallery or the website. */
export interface DocAssets {
  diagram: (name: string) => string | undefined;
  icon: (name: string) => string | undefined;
  screen: (name: string) => { src: string; width?: number; height?: number } | undefined;
}

/** A page of one section, as HTML: `file` is its path under the section's folder. */
export interface DocHtml {
  slug: string;
  title: string;
  group?: string;
  file: string;
  html: string;
}

const LINK = /^((?:\.\.\/)?(?:[\w-]+\/)?\d+-[\w-]+\.md)(?:#([\w-]+))?$/;
const ACRONYMS: Record<string, string> = { ai: "AI", api: "API", sdk: "SDK", cli: "CLI" };

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** An app's icon file name: `VS Code` is vs-code (.svg, .png or .webp in icons/apps/). */
export const iconName = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

/** A ```dock block. On a phone it wraps into even rows of at most 5: 6 apps are 3 + 3, 9 are 5 + 4. */
function dock(label: string, text: string, assets: DocAssets): string {
  const apps = text.split("\n").map((l) => l.trim()).filter(Boolean);
  const cols = Math.ceil(apps.length / Math.ceil(apps.length / 5));
  const items = apps.map((name) => {
    const src = assets.icon(name);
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

/** Resolve the same links for the gallery, the website and its Markdown downloads. */
export function docLink(href: string, slugs: ReadonlyMap<string, string>, file: string): string {
  if (/^[a-z]+:/.test(href) || href.startsWith("#/")) return href;
  if (href.startsWith("#")) return `#/${slugs.get(file)}/${href.slice(1)}`;
  if (!href.includes(".md")) return href;
  const m = LINK.exec(href);
  const slug = m && slugs.get(resolvePath(file, m[1]));
  if (!slug) throw new Error(`docs: ${file} links to ${href}, which is no page`);
  return `#/${slug}${m[2] ? `/${m[2]}` : ""}`;
}

/** One Markdown page's HTML. `slugs`: each page's path to its slug. */
export function render(source: string, slugs: ReadonlyMap<string, string>, file: string, assets: DocAssets): string {
  const md = new Marked({
    gfm: true,
    walkTokens(token) {
      if (token.type === "link") token.href = docLink(token.href, slugs, file);
    },
    renderer: {
      image({ href, text }) {
        const path = resolvePath(file, href);
        const name = /^screens\/([\w-]+\.png)$/.exec(path)?.[1];
        if (!name) return false;
        const screen = assets.screen(name);
        if (!screen) throw new Error(`docs: ${file} has no screenshot ${name}`);
        const size = screen.width && screen.height ? ` width="${screen.width}" height="${screen.height}"` : "";
        return `<img class="doc-screen" src="${escape(screen.src)}" alt="${escape(text)}"${size} loading="lazy" decoding="async">`;
      },
      code({ text, lang }) {
        const m = /^dock(?:\s+(.*))?$/.exec(lang?.trim() ?? "");
        if (m) return dock(m[1]?.trim() ?? "", text, assets);
        return `<pre class="doc-code" data-language="${escape(lang ?? "")}"><code>${escape(text)}</code></pre>\n`;
      },
      heading({ tokens, depth }) {
        const inner = this.parser.parseInline(tokens);
        return depth === 1 ? `<h1>${inner}</h1>\n` : `<h${depth} id="${headingId(inner)}">${inner}</h${depth}>\n`;
      },
    },
  });
  return (md.parse(source) as string)
    .replace(/<!-- bundle -->/g, '<div data-bundle-example><p>With JavaScript on, you can inspect the counter’s files and byte ranges here. You can also <a href="#/pack">pack the example yourself</a>.</p></div>')
    .replace(/<table>/g, '<div class="doc-table"><table>')
    .replace(/<\/table>/g, "</table></div>")
    .replace(/<!-- diagram:([\w-]+) -->/g, (_, name: string) => {
      const svg = assets.diagram(name);
      if (!svg) throw new Error(`docs: ${file} has no diagram ${name}`);
      return `<figure class="diagram">${svg}</figure>`;
    });
}

export { apiPagePath } from "./doc-names.ts";

/** A folder's title: "02-essays" → "Essays", "01-frame-protocol" → "Frame Protocol". */
export const groupTitle = (folder: string) =>
  folder
    .replace(/^\d+-/, "")
    .split("-")
    .map((w) => ACRONYMS[w] ?? w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");

/**
 * A section's pages, from its files' text by their paths under its folder ("01-what-is-alto.md",
 * "02-essays/01-….md"): its top-level pages, then its folders' pages, each in order.
 */
export function docPages(sources: Record<string, string>, assets: DocAssets): { top: DocHtml[]; grouped: DocHtml[] } {
  const files = Object.keys(sources).sort((a, b) => Number(a.includes("/")) - Number(b.includes("/")) || a.localeCompare(b));
  const slugs = new Map(
    files.map((f) => {
      const m = PAGE_FILE.exec(f);
      if (!m) throw new Error(`docs: ${f} is not named [<folder>/]<nn>-<slug>.md`);
      return [f, m[2]] as const;
    }),
  );
  const pages = files.map((f): DocHtml => {
    const source = sources[f];
    const title = /^# (.+)$/m.exec(source)?.[1];
    if (!title) throw new Error(`docs: ${f} has no "# " title`);
    const folder = PAGE_FILE.exec(f)![1];
    return { slug: slugs.get(f)!, title, ...(folder && { group: groupTitle(folder) }), file: f, html: render(source, slugs, f, assets) };
  });
  return { top: pages.filter((p) => !p.group), grouped: pages.filter((p) => p.group) };
}

/** Display order and names shared by both readers. The folder names and historic top-level paths are stable.
 * Essays are working notes in the gallery, separate from the published guides. */
const SECTIONS = [
  ["use", "Start here", "01-what-is-alto.md", "01-start-here"],
  ["use", "Apps and files", "02-apps-and-files"],
  ["use", "Projects", "02-projects"],
  ["use", "AI and agents", "03-ai-and-agents"],
  ["use", "Help and privacy", "04-help"],
  ["build", "Get started", "05-building-apps"],
  ["build", "Developer tools", "06-developer-tools"],
  ["build", "How apps work", "02-web-apps-as-files.md", "07-app-development"],
  ["build", "Embedding", "03-embed-an-app.md", "08-embedding"],
] as const;

export function guides(pages: ReturnType<typeof docPages>) {
  const all = [...pages.top, ...pages.grouped];
  const sections = SECTIONS.flatMap(([category, group, ...paths]) =>
    paths.flatMap((path) => all.filter((p) => p.file.split("/")[0] === path).map((p) => ({ ...p, group, category }))),
  );
  for (const page of all) {
    if (!page.file.startsWith("02-essays/") && !sections.some((p) => p.file === page.file)) throw new Error(`docs: add ${page.file} to a section`);
  }
  return sections;
}

/** An example's README: its title (its first line, a "# " heading) and the rest up to its first "## " section (Notes, for its readers). */
export function readme(text: string): { title: string; body: string } {
  const [first, ...rest] = text.split("\n");
  const end = rest.findIndex((l) => l.startsWith("## "));
  return { title: first.replace(/^#\s*/, ""), body: (end < 0 ? rest : rest.slice(0, end)).join("\n").trim() };
}
