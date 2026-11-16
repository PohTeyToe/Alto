// The appOS Docs app: a static, signed appOS app (did:web:simonfarshid.com:apps:docs).
// Pages are the Markdown files in content/, rendered to HTML at build time,
// so the bundle carries no Markdown parser. Edit them, then publish with
// `pnpm docs:publish` (scripts/docs-publish.mjs).
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Marked } from "marked";
import { defineConfig, type Plugin } from "vite";
import { TOOL_DEFS } from "../../src/lib/tool-defs.ts";

const root = import.meta.dirname;
const contentDir = resolve(root, "content");
const PAGES_ID = "virtual:docs-pages";

/** `01-app-files.md` → `app-files`. The number only orders the sidebar. */
export function slugOf(file: string): string {
  return file.replace(/\.md$/, "").replace(/^\d+-/, "");
}

const escape = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function headingId(text: string): string {
  return text
    .toLowerCase()
    .replace(/<[^>]+>/g, "")
    .replace(/&[a-z]+;/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function toolsHtml(): string {
  return (
    `<ul class="tools">` +
    TOOL_DEFS.map((t) => `<li><code>${escape(t.name)}</code> ${escape(t.description)}</li>`).join("") +
    `</ul>`
  );
}

export interface DocPage {
  slug: string;
  title: string;
  html: string;
  sections: { id: string; title: string }[];
}

/** Renders one Markdown page. Links to `other-page.md` become `#/other-page`. */
export function renderPage(file: string, source: string): DocPage {
  const sections: DocPage["sections"] = [];
  let title = slugOf(file);
  const md = new Marked({
    gfm: true,
    walkTokens(token) {
      if (token.type === "link") {
        const m = /^(?:\.\/)?([\w-]+)\.md(#[\w-]+)?$/.exec(token.href);
        if (m) token.href = `#/${slugOf(`${m[1]}.md`)}${m[2] ? `/${m[2].slice(1)}` : ""}`;
      }
    },
    renderer: {
      heading({ tokens, depth, text }) {
        const inner = this.parser.parseInline(tokens);
        if (depth === 1) {
          title = text;
          return `<h1>${inner}</h1>`;
        }
        const id = headingId(inner);
        if (depth === 2) sections.push({ id, title: text.replace(/`/g, "") });
        return `<h${depth} id="${id}"><a class="anchor" href="#" data-section="${id}">${inner}</a></h${depth}>`;
      },
      link({ href, tokens }) {
        const inner = this.parser.parseInline(tokens);
        const external = /^https?:/.test(href);
        return `<a href="${escape(href)}"${external ? ' target="_blank" rel="noreferrer"' : ""}>${inner}</a>`;
      },
    },
  });
  const html = (md.parse(source) as string).replace("<!-- appos:tools -->", toolsHtml());
  return { slug: slugOf(file), title, html, sections };
}

export function loadPages(dir = contentDir): DocPage[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith(".md"))
    .sort()
    .map((f) => renderPage(f, readFileSync(resolve(dir, f), "utf8")));
}

/**
 * virtual:docs-pages (the rendered pages) and manifest.webmanifest, made
 * from manifest.json here. scripts/docs-publish.mjs sets the version
 * (APPOS_DOCS_VERSION) and, for the local feed or tests, the update URL and
 * DID (APPOS_DOCS_UPDATE, APPOS_DOCS_DID).
 */
function docs(): Plugin {
  const manifest = () => {
    const m = JSON.parse(readFileSync(resolve(root, "manifest.json"), "utf8"));
    // Version and build live in the feeds (public/apps/docs/updates.json, the
    // dev feed); `pnpm docs:dev` serves "0" with no build.
    m.version = process.env.APPOS_DOCS_VERSION || "0";
    if (process.env.APPOS_DOCS_BUILD) m.appos.build = Number(process.env.APPOS_DOCS_BUILD);
    if (process.env.APPOS_DOCS_UPDATE) m.appos.update = process.env.APPOS_DOCS_UPDATE;
    if (process.env.APPOS_DOCS_DEV_FEED) m.appos.channels = { ...m.appos.channels, dev: process.env.APPOS_DOCS_DEV_FEED };
    if (process.env.APPOS_DOCS_DID) m.appos.did = process.env.APPOS_DOCS_DID;
    return m as {
      version: string;
      appos: { did: string; update: string; build?: number; channels?: Record<string, string> };
    };
  };
  return {
    name: "appos-docs",
    resolveId: (id) => (id === PAGES_ID ? `\0${PAGES_ID}` : undefined),
    load(id) {
      if (id !== `\0${PAGES_ID}`) return;
      for (const f of readdirSync(contentDir)) this.addWatchFile(resolve(contentDir, f));
      this.addWatchFile(resolve(root, "manifest.json"));
      const m = manifest();
      return (
        `export const pages = ${JSON.stringify(loadPages())};\n` +
        `export const version = ${JSON.stringify(m.version)};\n` +
        `export const build = ${JSON.stringify(m.appos.build ?? null)};`
      );
    },
    configureServer(server) {
      server.watcher.add(contentDir);
      const reload = (file: string) => {
        if (!file.startsWith(contentDir)) return;
        const mod = server.moduleGraph.getModuleById(`\0${PAGES_ID}`);
        if (mod) server.moduleGraph.invalidateModule(mod);
        server.ws.send({ type: "full-reload" });
      };
      server.watcher.on("add", reload).on("change", reload).on("unlink", reload);
      server.middlewares.use("/manifest.webmanifest", (_req, res) => {
        res.setHeader("content-type", "application/manifest+json");
        res.end(JSON.stringify(manifest(), null, 2));
      });
    },
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "manifest.webmanifest", source: `${JSON.stringify(manifest(), null, 2)}\n` });
    },
  };
}

export default defineConfig({
  root,
  base: "/",
  plugins: [docs()],
  server: { port: 10062, strictPort: true, host: "127.0.0.1" },
  build: { outDir: resolve(root, "dist"), emptyOutDir: true },
});
