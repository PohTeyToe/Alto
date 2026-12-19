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

/** What a page shows besides its text: a diagram's SVG, by its name, and an app icon's URL, by the app's name. */
export interface DocAssets {
  diagram: (name: string) => string | undefined;
  icon: (name: string) => string | undefined;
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
const ACRONYMS: Record<string, string> = { api: "API", sdk: "SDK", cli: "CLI" };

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

/** One Markdown page's HTML. `slugs`: each page's path to its slug. Code blocks are plain, but for ```dock. */
export function render(source: string, slugs: ReadonlyMap<string, string>, file: string, assets: DocAssets): string {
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
        if (m) return dock(m[1]?.trim() ?? "", text, assets);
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
      const svg = assets.diagram(name);
      if (!svg) throw new Error(`docs: ${file} has no diagram ${name}`);
      return `<figure class="diagram">${svg}</figure>`;
    });
}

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

/** An example's README: its title (its first line, a "# " heading) and the rest up to its first "## " section (Notes, for its readers). */
export function readme(text: string): { title: string; body: string } {
  const [first, ...rest] = text.split("\n");
  const end = rest.findIndex((l) => l.startsWith("## "));
  return { title: first.replace(/^#\s*/, ""), body: (end < 0 ? rest : rest.slice(0, end)).join("\n").trim() };
}
