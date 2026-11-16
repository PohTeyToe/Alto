// Builds an example app with Vite and packs its dist/ into a Web Bundle.
// Usage: pnpm bundle examples/todo  ->  examples/todo.wbn
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { extname, join, relative, resolve, sep } from "node:path";
import { BundleBuilder } from "wbn";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".wasm": "application/wasm",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".webmanifest": "application/manifest+json",
};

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

const builder = new BundleBuilder("b2");
for (const file of walk(dist).sort()) {
  const path = "/" + relative(dist, file).split(sep).join("/");
  const type = MIME[extname(file).toLowerCase()] ?? "application/octet-stream";
  const body = readFileSync(file);
  builder.addExchange(path, 200, { "content-type": type }, body);
  if (path === "/index.html") {
    builder.addExchange("/", 200, { "content-type": type }, body);
  }
}
builder.setPrimaryURL("/");

const out = `${appDir}.wbn`;
const bytes = builder.createBundle();
writeFileSync(out, bytes);
console.log(`wrote ${relative(process.cwd(), out)} (${bytes.length} bytes)`);
