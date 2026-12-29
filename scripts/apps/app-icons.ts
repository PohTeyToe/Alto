// The App Store's icons at /apps/<app>/icon.svg, from each app's own (apps/<app>/public/icon.svg) rather than a second
// copy in the dashboard's public/apps/: for each app its catalog (public/apps/catalog.json) shows with that icon, or
// whose DID document is public/apps/<app>/did.json. Copied into production builds, and served by the dev server.
// Also checks, in dev and at build, that the catalog agrees with the apps and with the store's folder list (checkCatalog),
// and serves the apps the catalog doesn't list yet beside it, at /apps/unpublished.json (unpublished).
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { Plugin } from "vite";
import { APPS, checkCatalog, didFolders, feedUrl, readCatalog, unpublished } from "./app-catalog.ts";

const unpublishedJson = (apps: ReturnType<typeof unpublished>) => JSON.stringify({ apps: apps.map(({ dir: _, ...a }) => a) });
const UNPUBLISHED = "/apps/unpublished.json";
const iconPath = (app: string) => `/apps/${app}/icon.svg`;

function appAssets(publicDir: string) {
  const catalog = readCatalog(publicDir);
  const listed = catalog.apps.flatMap((a) => /^([a-z0-9-]+)\/icon\.svg$/.exec(a.icon ?? "")?.[1] ?? []);
  const folders = didFolders(publicDir);
  const unpublishedApps = unpublished(catalog);
  const names = new Set([...listed, ...folders, ...unpublishedApps.map((a) => a.dir)]);
  const icons = new Map<string, string>();
  for (const name of names) {
    const icon = join(APPS, name, "public/icon.svg");
    if (existsSync(icon) && !existsSync(join(publicDir, "apps", name, "icon.svg"))) icons.set(iconPath(name), icon);
  }
  return { icons, unpublishedApps };
}

export function altoAppIcons(): Plugin {
  let publicDir = "";
  let outDir = "";
  return {
    name: "alto-app-icons",
    configResolved(config) {
      publicDir = config.publicDir;
      outDir = resolve(config.root, config.build.outDir);
      checkCatalog(publicDir);
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = (req.url ?? "").split("?")[0]!;
        if (path === UNPUBLISHED) {
          res.setHeader("Content-Type", "application/json");
          const catalog = readCatalog(publicDir);
          return res.end(unpublishedJson(unpublished(catalog)));
        }
        // A store app's builds are uploaded to production alone, so its feed is relayed from there: the store's apps
        // open here, and fork into App drafts, from the builds production lists. An app made on alto-os.com: its feed.json there.
        const feed = /^\/apps\/([a-z0-9-]+\/(?:updates|feed)\.json)$/.exec(path)?.[1];
        if (feed && !existsSync(join(publicDir, "apps", feed))) {
          return void fetch(feedUrl(feed, feed.endsWith("/feed.json"))).then(
            async (from) => {
              res.statusCode = from.status;
              res.setHeader("Content-Type", from.headers.get("content-type") ?? "application/json");
              res.end(Buffer.from(await from.arrayBuffer()));
            },
            () => {
              res.statusCode = 502;
              res.end();
            },
          );
        }
        const app = path.split("/")[2];
        if (!app || path !== iconPath(app)) return next();
        const icon = appAssets(publicDir).icons.get(path);
        if (!icon) return next();
        res.setHeader("Content-Type", "image/svg+xml");
        res.end(readFileSync(icon));
      });
    },
    // After the bundle is written, so the service worker (scripts/build/pwa.ts) neither precaches them nor changes with them,
    // as with the rest of workers/dashboard/public/apps/.
    writeBundle() {
      const { icons, unpublishedApps } = appAssets(publicDir);
      for (const [path, icon] of icons) {
        const to = join(outDir, path);
        mkdirSync(dirname(to), { recursive: true });
        copyFileSync(icon, to);
      }
      mkdirSync(join(outDir, "apps"), { recursive: true });
      writeFileSync(join(outDir, UNPUBLISHED), unpublishedJson(unpublishedApps));
    },
  };
}
