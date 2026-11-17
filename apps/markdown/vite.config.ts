// Markdown: an appOS app where each file is one Markdown document
// (did:web:appos.assistant-ui.workers.dev:apps:markdown). A static bundle,
// signed and published with `pnpm markdown:publish` (scripts/markdown-publish.mjs).
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";

const root = import.meta.dirname;

/** manifest.json with the version, build, feed and DID markdown-publish sets. */
function readManifest() {
  const m = JSON.parse(readFileSync(resolve(root, "manifest.json"), "utf8"));
  m.version = process.env.APPOS_MARKDOWN_VERSION || "0";
  if (process.env.APPOS_MARKDOWN_BUILD) m.appos.build = Number(process.env.APPOS_MARKDOWN_BUILD);
  if (process.env.APPOS_MARKDOWN_UPDATE) m.appos.update = process.env.APPOS_MARKDOWN_UPDATE;
  if (process.env.APPOS_MARKDOWN_DID) m.appos.did = process.env.APPOS_MARKDOWN_DID;
  return m as { version: string; appos: { did: string } };
}

function manifest(): Plugin {
  const text = () => `${JSON.stringify(readManifest(), null, 2)}\n`;
  return {
    name: "markdown-manifest",
    configureServer(server) {
      server.middlewares.use("/manifest.webmanifest", (_req, res) => {
        res.setHeader("content-type", "application/manifest+json");
        res.end(text());
      });
    },
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "manifest.webmanifest", source: text() });
    },
  };
}

export default defineConfig({
  root,
  base: "/",
  plugins: [manifest()],
  // Copy-link builds /a/<DID>/… links, so the page needs its own DID.
  define: { __MARKDOWN_DID__: JSON.stringify(readManifest().appos.did) },
  server: { port: 10066, strictPort: true, host: "127.0.0.1" },
  build: { outDir: resolve(root, "dist"), emptyOutDir: true },
});
