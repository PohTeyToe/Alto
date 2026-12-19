// The viewer, built to viewer/dist, which the host serves at / (pnpm -C packages/trajectory-tail viewer:build;
// trajectory-tail watch builds it when dist is missing).
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig, type Plugin } from "vite";

/**
 * The viewer draws only the trees the host made: the converter and highlighter the transcript loads for a document
 * (its `import("../tree.js")`) are left out, so the page carries no parser, grammar or highlighter.
 */
const NO_CONVERTER = "\0trajectory-tail:no-converter";
const noConverter: Plugin = {
  name: "trajectory-tail:no-converter",
  enforce: "pre",
  resolveId: (id, importer) => (id === "../tree.js" && importer?.includes("@assistant-ui/trajectory") ? NO_CONVERTER : null),
  load: (id) => (id === NO_CONVERTER ? `export const toTree = () => { throw new Error("trajectory-tail draws the host's trees only"); };\nexport const highlight = toTree;\n` : null),
};

export default defineConfig({
  root: import.meta.dirname,
  base: "./",
  logLevel: "warn",
  plugins: [noConverter, react(), tailwindcss()],
  build: { outDir: "dist", emptyOutDir: true },
});
