// Builds every example's app with the example's own `build:app` script, which packs it into the example's
// public/apps/<slug>.wbn, and copies that bundle into the gallery's public/apps/, where the example's host page loads it.
// `node scripts/build-apps.ts <slug>` builds one.
//
// The bundles are unsigned, so an app's identity is the URL this site serves it from: keep the name stable, or the
// app gets a new origin and empty storage on every build.
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { exampleFolders } from "./examples.ts";

const root = resolve(import.meta.dirname, "..");
const only = process.argv[2];
const out = resolve(root, "public/apps");
mkdirSync(out, { recursive: true });
let failed = false;
for (const { folder, slug } of exampleFolders(readdirSync(resolve(root, "examples")))) {
  if (only && only !== slug) continue;
  const dir = resolve(root, "examples", folder);
  console.log(`${slug}:`);
  try {
    execFileSync("pnpm", ["run", "--silent", "build:app"], { cwd: dir, stdio: ["ignore", "ignore", "inherit"] });
    const bundle = resolve(dir, "public/apps", `${slug}.wbn`);
    cpSync(bundle, resolve(out, `${slug}.wbn`));
  } catch (error) {
    failed = true;
    console.error(`${slug}: ${error instanceof Error ? error.message : String(error)}`);
  }
}
if (failed) process.exit(1);
