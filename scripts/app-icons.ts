// The App Store's icons at /apps/<app>/icon.svg, from each app's own (apps/<app>/public/icon.svg) rather than a second
// copy in the dashboard's public/apps/: for each app its catalog (public/apps/catalog.json) shows with that icon, or
// whose DID document is public/apps/<app>/did.json. Copied into production builds, and served by the dev server.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { Plugin } from "vite";

const APPS = join(import.meta.dirname, "../apps");

/** Each icon's path on the site ("/apps/riff/icon.svg") and the file it is. */
function appIcons(publicDir: string): Map<string, string> {
  const catalog = JSON.parse(readFileSync(join(publicDir, "apps/catalog.json"), "utf8")) as { apps: { icon?: string }[] };
  const names = new Set([
    ...catalog.apps.flatMap((a) => /^([a-z0-9-]+)\/icon\.svg$/.exec(a.icon ?? "")?.[1] ?? []),
    ...readdirSync(join(publicDir, "apps")).filter((name) => existsSync(join(publicDir, "apps", name, "did.json"))),
  ]);
  const icons = new Map<string, string>();
  for (const name of names) {
    const icon = join(APPS, name, "public/icon.svg");
    if (existsSync(icon) && !existsSync(join(publicDir, "apps", name, "icon.svg"))) icons.set(`/apps/${name}/icon.svg`, icon);
  }
  return icons;
}

export function apposAppIcons(): Plugin {
  let publicDir = "";
  let outDir = "";
  return {
    name: "appos-app-icons",
    configResolved(config) {
      publicDir = config.publicDir;
      outDir = resolve(config.root, config.build.outDir);
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const icon = appIcons(publicDir).get((req.url ?? "").split("?")[0]!);
        if (!icon) return next();
        res.setHeader("Content-Type", "image/svg+xml");
        res.end(readFileSync(icon));
      });
    },
    // After the bundle is written, so the service worker (scripts/pwa.ts) neither precaches them nor changes with them,
    // as with the rest of workers/dashboard/public/apps/.
    writeBundle() {
      for (const [path, icon] of appIcons(publicDir)) {
        const to = join(outDir, path);
        mkdirSync(dirname(to), { recursive: true });
        copyFileSync(icon, to);
      }
    },
  };
}
