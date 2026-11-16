import { resolve } from "node:path";
import { defineConfig } from "vite";

// The service worker ships as one classic (non-module) script so it works in
// every browser that supports service workers.
const root = import.meta.dirname;

export default defineConfig({
  root,
  build: {
    outDir: resolve(root, "dist"),
    emptyOutDir: false,
    lib: {
      entry: resolve(root, "src/sw.ts"),
      formats: ["iife"],
      name: "apposSandboxSw",
      fileName: () => "__appos/sw.js",
    },
  },
});
