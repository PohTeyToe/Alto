import { defineConfig } from "vite";

// gallery/worker.ts as one module for Cloudflare Workers, its dependencies bundled in.
export default defineConfig({
  ssr: { target: "webworker", noExternal: true },
  build: { ssr: "gallery/worker.ts", outDir: "dist-worker", emptyOutDir: true },
});
