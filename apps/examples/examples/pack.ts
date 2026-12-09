// Turns an example's app into an unsigned appOS bundle (.wbn) that a page on this site can embed.
//
// An app is a built website: index.html at its root, its assets and a web app manifest. Vite builds most examples;
// a Next.js app builds with `next build`, whose appOS adapter (in its next.config.ts) writes .next/appos/. Then
// pack() from @assistant-ui/appos/pack writes the bundle. The bundle is unsigned, so its identity is the URL this site
// serves it from: keep the name stable, or the app gets a new origin and empty storage on every build.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import react from "@vitejs/plugin-react";
import { build } from "vite";
import { pack } from "@assistant-ui/appos/pack";

/** Builds the app in `appDir` and packs it as `out`, e.g. public/apps/hello.wbn. Vite builds into `buildDir`. */
export async function packApp(appDir: string, buildDir: string, out: string) {
  if (existsSync(join(appDir, "next.config.ts"))) {
    const next = createRequire(import.meta.url).resolve("next/dist/bin/next");
    execFileSync(process.execPath, [next, "build"], { cwd: appDir, stdio: ["ignore", "ignore", "inherit"] });
    return pack({ dir: join(appDir, ".next", "appos"), out });
  }
  await build({
    root: appDir,
    base: "/",
    plugins: [react()],
    logLevel: "warn",
    build: { outDir: buildDir, emptyOutDir: true },
  });
  return pack({ dir: buildDir, out });
}
