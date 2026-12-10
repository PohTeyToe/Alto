// Builds every example's app (examples/<nn>-<slug>/app), which packs itself into public/apps/<slug>.wbn, where its
// host page loads it. A Vite app's vite.config.ts packs it with appos() from @assistant-ui/appos/vite. A Next.js app's
// next.config.ts sets appOS's adapter, so `next build` also writes .next/appos/, packed here with pack(). An example
// without app/ embeds another example's app. `node scripts/build-apps.ts <slug>` builds one.
//
// The bundles are unsigned, so an app's identity is the URL this site serves it from: keep the name stable, or the
// app gets a new origin and empty storage on every build.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { pack } from "@assistant-ui/appos/pack";
import { build } from "vite";
import { exampleFolders } from "./examples.ts";

const root = resolve(import.meta.dirname, "..");
const only = process.argv[2];
let failed = false;
for (const { folder, slug } of exampleFolders(readdirSync(resolve(root, "examples")))) {
  const app = resolve(root, "examples", folder, "app");
  if ((only && only !== slug) || !existsSync(app)) continue;
  try {
    if (existsSync(join(app, "next.config.ts"))) {
      const next = createRequire(import.meta.url).resolve("next/dist/bin/next");
      execFileSync(process.execPath, [next, "build"], { cwd: app, stdio: ["ignore", "ignore", "inherit"] });
      const { out, size } = await pack({ dir: join(app, ".next", "appos"), out: resolve(root, "public/apps", `${slug}.wbn`) });
      console.log(`${slug}: packed ${out.slice(root.length + 1)} (${Math.round(size / 1024)} KB)`);
    } else {
      console.log(`${slug}:`);
      await build({ root: app });
    }
  } catch (error) {
    failed = true;
    console.error(`${slug}: ${error instanceof Error ? error.message : String(error)}`);
  }
}
if (failed) process.exit(1);
