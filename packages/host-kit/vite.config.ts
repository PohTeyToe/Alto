// pnpm host:kit: packages/host-kit/kit.ts as one ES module for Node, every dependency
// inlined (dist-host/appos-host-kit.js); packages/host-kit/build.mjs puts its types
// (packages/host-kit/appos-host-kit.d.ts) beside it.
import { defineConfig } from "vite";

export default defineConfig({
  publicDir: false,
  build: {
    ssr: "packages/host-kit/kit.ts",
    outDir: "dist-host",
    emptyOutDir: true,
    target: "node22",
    minify: false,
    sourcemap: false,
    // One file a host vendors: the MCP SDK the custom connections' sign-in imports when it runs goes in it too.
    rolldownOptions: { output: { entryFileNames: "appos-host-kit.js", format: "es", inlineDynamicImports: true } },
  },
  ssr: { noExternal: true, target: "node" },
});
