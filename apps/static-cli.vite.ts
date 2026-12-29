// Shared Vite config for an app's standalone Node CLI: bundles `entry` into dist/<command>.mjs, leaving node:* imports external.
import { defineConfig } from "vite";

export function staticCli(root: string, command: string, entry = `${command}.ts`) {
  return defineConfig({
    root,
    logLevel: "warn",
    ssr: { noExternal: true, target: "node" },
    build: {
      ssr: entry,
      outDir: "dist",
      emptyOutDir: true,
      target: "node22",
      minify: false,
      rolldownOptions: { output: { entryFileNames: `${command}.mjs`, format: "es" } },
    },
  });
}
