// Packs every example's app (examples/<nn>-<slug>/app) into public/apps/<slug>.wbn, where its host page loads it.
// An example without app/ embeds another example's app. `node scripts/build-apps.ts <slug>` packs one.
import { existsSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { packApp } from "../examples/pack.ts";
import { exampleFolders } from "./examples.ts";

const root = resolve(import.meta.dirname, "..");
const only = process.argv[2];
let failed = false;
for (const { folder, slug } of exampleFolders(readdirSync(resolve(root, "examples")))) {
  if ((only && only !== slug) || !existsSync(resolve(root, "examples", folder, "app"))) continue;
  try {
    const { out, size } = await packApp(resolve(root, "examples", folder, "app"), resolve(root, ".apps", slug), resolve(root, "public/apps", `${slug}.wbn`));
    console.log(`${slug}: ${out.slice(root.length + 1)} (${Math.round(size / 1024)} KB)`);
  } catch (error) {
    failed = true;
    console.error(`${slug}: ${error instanceof Error ? error.message : String(error)}`);
  }
}
if (failed) process.exit(1);
