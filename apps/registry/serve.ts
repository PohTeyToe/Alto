// The registry's items as files of the dashboard's: https://alto-os.com/r/<piece>.json, registry.json, which lists them,
// and the pictures the examples show. Written as the dashboard is built, so they are the kit as it is on main.
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { Plugin } from "vite";
import { registry } from "./registry.ts";

export function altoRegistry(): Plugin {
  let outDir = "";
  return {
    name: "alto-registry",
    apply: "build",
    configResolved(config) {
      outDir = join(resolve(config.root, config.build.outDir), "r");
    },
    // After the bundle, as the apps' icons are (scripts/app-icons.ts): the service worker keeps none of it.
    async writeBundle() {
      const { items, pictures } = await registry();
      mkdirSync(join(outDir, "pictures"), { recursive: true });
      for (const item of items) writeFileSync(join(outDir, `${item.name}.json`), JSON.stringify(item));
      const list = items.map(({ $schema: _, files, ...item }) => ({ ...item, files: files.map(({ content: _, ...file }) => file) }));
      writeFileSync(join(outDir, "registry.json"), JSON.stringify({ $schema: "https://ui.shadcn.com/schema/registry.json", name: "alto", homepage: "https://alto-os.com", items: list }));
      for (const [name, file] of pictures) copyFileSync(file, join(outDir, "pictures", name));
    },
  };
}
