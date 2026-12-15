// The App Store's apps for the explore page, as the module "virtual:store-apps": each app's name, description and
// icon, read from the catalog (public/apps/catalog.json) when the page is built. The catalog itself is for members
// (workers/dashboard/store.ts), so the page can't fetch it, and only what the page shows is copied: no DID, feed or
// bundle. Icons go through Vite, into the page's own files, which are for everyone (members-only.ts isLandingFile).
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Plugin } from "vite";

const dashboard = join(import.meta.dirname, "..");
const catalog = join(dashboard, "public/apps/catalog.json");
const ID = "virtual:store-apps";

/** The icon's file: the app's own (apps/<app>/public/), else the copy beside the catalog. */
function iconFile(icon: string | undefined) {
  if (!icon || /^[a-z]+:/i.test(icon)) return undefined;
  const own = join(dashboard, "../../apps", icon.split("/")[0]!, "public", icon.split("/").pop()!);
  return [own, join(dashboard, "public/apps", icon)].find(existsSync);
}

export function storeApps(): Plugin {
  return {
    name: "appos-store-apps",
    resolveId: (id) => (id === ID ? "\0" + ID : undefined),
    load(id) {
      if (id !== "\0" + ID) return;
      this.addWatchFile(catalog);
      const { apps } = JSON.parse(readFileSync(catalog, "utf8")) as { apps: { name: string; description: string; icon?: string }[] };
      const icons = apps.map((app) => iconFile(app.icon));
      const imports = icons.map((file, i) => (file ? `import icon${i} from ${JSON.stringify(file + "?url")};` : ""));
      const rows = apps.map((app, i) => `{ name: ${JSON.stringify(app.name)}, description: ${JSON.stringify(app.description)}, icon: ${icons[i] ? `icon${i}` : "undefined"} }`);
      return `${imports.join("\n")}\nexport default [\n${rows.join(",\n")}\n];\n`;
    },
  };
}
