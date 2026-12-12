// Builds an example app with Vite and packs its dist/ into a Web Bundle.
// Usage: pnpm bundle examples/todo  ->  examples/todo.wbn
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { packFiles } from "../workers/dashboard/src/lib/pack.ts";

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

const arg = process.argv[2];
if (!arg) {
  console.error("usage: pnpm bundle <app-dir>");
  process.exit(1);
}
const appDir = resolve(arg.replace(/\/+$/, ""));
const repoRoot = resolve(import.meta.dirname, "..");
const viteConfig = join(appDir, "vite.config.ts");

if (existsSync(viteConfig)) {
  execFileSync(
    process.execPath,
    [join(repoRoot, "node_modules/vite/bin/vite.js"), "build", "--config", viteConfig],
    { stdio: "inherit" },
  );
}

const dist = existsSync(join(appDir, "dist")) ? join(appDir, "dist") : appDir;
if (!existsSync(join(dist, "index.html"))) {
  console.error(`no index.html in ${dist}`);
  process.exit(1);
}

const files = walk(dist).map((file) => ({
  path: "/" + relative(dist, file).split(sep).join("/"),
  body: readFileSync(file),
}));

const out = `${appDir}.wbn`;
const bytes = packFiles(files);
writeFileSync(out, bytes);
console.log(`wrote ${relative(process.cwd(), out)} (${bytes.length} bytes)`);
