// The Docs pages, the sidebar's Docs folder after the examples: the Markdown in gallery/docs/, then File format.
// A page is gallery/docs/<nn>-<slug>.md: the number orders it, the slug is its route (#/what-is-appos), and its first
// "# " line is its title. A link to another page is to its file ([Embed](03-embed-an-app.md)); a link to a file that
// is no page fails the build. `<!-- diagram:<name> -->` puts gallery/docs/<name>.svg there.
import { Marked } from "marked";
import type { ComponentType } from "react";
import FileFormat, { FILE_FORMAT } from "./FileFormat.tsx";

export interface DocPage {
  slug: string;
  title: string;
  Page: ComponentType;
}

/** The sidebar's folder for the Docs pages, and the picker's group. */
export const DOCS_AREA = "Docs";

const sources = import.meta.glob<string>("./docs/*.md", { query: "?raw", import: "default", eager: true });
const diagrams = import.meta.glob<string>("./docs/*.svg", { query: "?raw", import: "default", eager: true });

const PAGE_FILE = /^\d+-([\w-]+)\.md$/;

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** One Markdown page's HTML. Code blocks are the File format page's, plain. */
export function render(source: string, slugs: ReadonlySet<string>, file: string): string {
  const md = new Marked({
    gfm: true,
    walkTokens(token) {
      if (token.type !== "link" || /^[a-z]+:/.test(token.href) || !token.href.endsWith(".md")) return;
      const slug = PAGE_FILE.exec(token.href)?.[1];
      if (!slug || !slugs.has(slug)) throw new Error(`docs: ${file} links to ${token.href}, which is no page`);
      token.href = `#/${slug}`;
    },
    renderer: {
      code({ text }) {
        return `<pre class="doc-code"><code>${escape(text)}</code></pre>\n`;
      },
    },
  });
  return (md.parse(source) as string).replace(/<!-- diagram:([\w-]+) -->/g, (_, name: string) => {
    const svg = diagrams[`./docs/${name}.svg`];
    if (!svg) throw new Error(`docs: ${file} has no diagram ${name}`);
    return `<figure class="diagram">${svg}</figure>`;
  });
}

function markdownPages(): DocPage[] {
  const files = Object.keys(sources)
    .map((path) => path.slice("./docs/".length))
    .sort();
  const slugOf = (f: string) => {
    const slug = PAGE_FILE.exec(f)?.[1];
    if (!slug) throw new Error(`docs: ${f} is not named <nn>-<slug>.md`);
    return slug;
  };
  const slugs = new Set(files.map(slugOf));
  return files.map((f) => {
    const source = sources[`./docs/${f}`];
    const title = /^# (.+)$/m.exec(source)?.[1];
    if (!title) throw new Error(`docs: ${f} has no "# " title`);
    const html = render(source, slugs, f);
    return {
      slug: slugOf(f),
      title,
      Page: () => <article className="doc" dangerouslySetInnerHTML={{ __html: html }} />,
    };
  });
}

export const DOCS: DocPage[] = [...markdownPages(), { ...FILE_FORMAT, Page: FileFormat }];
