// Builds dist/alto.js (`pnpm cli-npm:build`), the whole of @alto-os/cli in one file: src/alto.ts with the CLI's own
// signature check (packages/cli/src/release.ts) in it. npm Publish builds it before it packs.
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  logLevel: "warn",
  publicDir: false,
  build: { ssr: here("./src/alto.ts"), outDir: here("./dist"), emptyOutDir: true, minify: false, target: "node22", rolldownOptions: { output: { entryFileNames: "alto.js" } } },
});
