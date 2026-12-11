import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { exampleRoutes } from "./gallery/server.ts";

export default defineConfig({
  plugins: [react(), exampleRoutes()],
  // The source viewer's grammars: only the examples' languages (gallery/shiki-langs.ts), not all of Shiki's.
  resolve: { alias: [{ find: /^shiki\/langs$/, replacement: fileURLToPath(new URL("gallery/shiki-langs.ts", import.meta.url)) }] },
  // An example's .gitignore, read raw for its Source tab, would otherwise be a chunk named .gitignore_raw-<hash>.js: a
  // dotfile, which static hosts may skip.
  build: { rolldownOptions: { output: { chunkFileNames: (chunk) => `assets/${chunk.name.replace(/^\.+/, "")}-[hash].js` } } },
  server: { port: 10195, strictPort: true },
  preview: { port: 10195, strictPort: true },
});
