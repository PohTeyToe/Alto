import { resolve } from "node:path";
import { defineConfig } from "vite";

// The sandbox origin. In dev it is served by `vite preview` on port 10032,
// a stand-in for `<app-key>.<sandbox-domain>`. `<key>.localhost:10032`
// gives each app its own origin locally.
const root = import.meta.dirname;

export const sandboxServer = {
  host: "0.0.0.0",
  port: 10032,
  strictPort: true,
  allowedHosts: ["mac-mini.taile68139.ts.net", ".localhost"],
  // sw.js lives under /__appos/ but controls the whole origin.
  headers: { "Service-Worker-Allowed": "/" },
};

export default defineConfig({
  root,
  // Unknown paths get index.html, the "no app here" page, which tells
  // appOS to boot the app when the service worker has nothing to serve.
  appType: "spa",
  build: {
    outDir: resolve(root, "dist"),
    emptyOutDir: true,
    rollupOptions: {
      input: {
        index: resolve(root, "index.html"),
        boot: resolve(root, "__appos/boot.html"),
      },
      output: {
        entryFileNames: "__appos/assets/[name]-[hash].js",
        chunkFileNames: "__appos/assets/[name]-[hash].js",
        assetFileNames: "__appos/assets/[name]-[hash][extname]",
      },
    },
  },
  server: sandboxServer,
  preview: sandboxServer,
});
