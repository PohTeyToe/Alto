// The docs for the explore page, as the module "virtual:docs": the examples gallery's own three sections (apps/examples,
// gallery/Docs.tsx), made into HTML when the page is built.
//   concepts  the Markdown pages directly in gallery/docs (<nn>-<slug>.md, not its essays)
//   api       gallery/api: its pages and its folders' pages ([<nn>-<folder>/]<nn>-<slug>.md), without the Sources line
//             each opens with (the repository's files, for whoever checks the page against them)
//   examples  each example's README.md (examples/<nn>-<area>/<nn>-<slug>/), up to its Notes (how the example was made)
// Each is { slug, category, group (an api page's folder or an example's area, as a title), title, summary (its first
// paragraph), minutes (to read, at 220 words a minute), html (without its title) }. The gallery keeps slugs apart.
// `<!-- diagram:<name> -->` is gallery/docs/<name>.svg, as in the gallery. A link to another of these pages opens it
// (data-doc), a link to the web opens a new tab, and a link to anything this site doesn't show is left as its words.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { Marked } from "marked";
import type { Plugin } from "vite";

const gallery = join(import.meta.dirname, "../../../apps/examples/gallery");
const examples = join(gallery, "../examples");
const ID = "virtual:docs";
const PAGE = /^\d+-([\w-]+)\.md$/;
const NUMBERED = /^\d+-([\w-]+)$/;
const ACRONYMS: Record<string, string> = { api: "API", sdk: "SDK", cli: "CLI" };

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const plain = (html: string) => html.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
const titleOf = (source: string) => /^# (.+)$/m.exec(source)?.[1];
/** The numbered names in a folder, in order. */
const numbered = (folder: string, name: RegExp) => readdirSync(folder).filter((f) => name.test(f)).sort();

type Source = { file: string; slug: string; category: "concepts" | "api" | "examples"; group?: string };

function sources(): Source[] {
  const api = join(gallery, "api");
  return [
    ...numbered(join(gallery, "docs"), PAGE).map((f): Source => ({ file: join(gallery, "docs", f), slug: PAGE.exec(f)![1]!, category: "concepts" })),
    ...numbered(api, PAGE).map((f): Source => ({ file: join(api, f), slug: PAGE.exec(f)![1]!, category: "api" })),
    // A folder's title: "01-frame-protocol" is "Frame Protocol".
    ...numbered(api, NUMBERED).flatMap((folder) => {
      const group = NUMBERED.exec(folder)![1]!.split("-").map((w) => ACRONYMS[w] ?? w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
      return numbered(join(api, folder), PAGE).map((f): Source => ({ file: join(api, folder, f), slug: PAGE.exec(f)![1]!, category: "api", group }));
    }),
    ...numbered(examples, NUMBERED).flatMap((area) => {
      const group = titleOf(readFileSync(join(examples, area, "README.md"), "utf8"));
      return numbered(join(examples, area), NUMBERED)
        .filter((example) => existsSync(join(examples, area, example, "README.md")))
        .map((example): Source => ({ file: join(examples, area, example, "README.md"), slug: NUMBERED.exec(example)![1]!, category: "examples", ...(group && { group }) }));
    }),
  ];
}

function pages(all: Source[]) {
  const slugs = new Map(all.map((s) => [s.file, s.slug]));
  return all.map(({ file, slug, category, group }) => {
    const marked = new Marked({
      renderer: {
        link({ href, tokens }) {
          const text = this.parser.parseInline(tokens);
          // Another page, by its file from this one's folder (a #heading in it is not followed).
          const to = slugs.get(resolve(dirname(file), href.split("#")[0]!));
          if (to && to !== slug) return `<a href="#${to}" data-doc="${to}">${text}</a>`;
          return /^https:\/\//.test(href) ? `<a href="${escape(href)}" target="_blank" rel="noopener">${text}</a>` : text;
        },
      },
    });
    const source = readFileSync(file, "utf8");
    const title = titleOf(source);
    if (!title) throw new Error(`docs: ${file} has no title`);
    const body = source
      .replace(/^# .+$/m, "")
      .replace(/^> \*\*Sources:\*\*.*\n(?:>.*\n)*/m, "")
      .replace(/\n## Notes\n[\s\S]*$/, "\n");
    const html = (marked.parse(body, { async: false }) as string).replace(/<!-- diagram:([\w-]+) -->/g, (_, name: string) => `<figure class="ex-prose-diagram">${readFileSync(join(gallery, "docs", `${name}.svg`), "utf8")}</figure>`);
    const summary = plain(/<p>([\s\S]*?)<\/p>/.exec(html)?.[1] ?? "");
    return { slug, category, ...(group && { group }), title, summary, minutes: Math.max(1, Math.round(plain(html).split(/\s+/).length / 220)), html };
  });
}

export function docs(): Plugin {
  return {
    name: "alto-explore-docs",
    resolveId: (id) => (id === ID ? "\0" + ID : undefined),
    load(id) {
      if (id !== "\0" + ID) return;
      // Each page's file, not its folder: Vite takes a watched path for an import of the module.
      const all = sources();
      for (const { file } of all) this.addWatchFile(file);
      return `export default ${JSON.stringify(pages(all))};\n`;
    },
  };
}
