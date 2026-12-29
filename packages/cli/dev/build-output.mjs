import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join, relative } from "node:path";
import { packFiles } from "../../app-bundle/src/pack.ts";
import { packedFolder, readPage } from "../../app-bundle/src/pack-walk.ts";
import { die, typedIn } from "./arguments.mjs";

/** A Next.js app: its build runs with Alto's adapter, which writes <distDir>/cache/alto/. */
export function isNext(dir, pkg) {
  return ["next.config.js", "next.config.mjs", "next.config.ts", "next.config.cjs"].some((f) => existsSync(join(dir, f))) || !!(pkg?.dependencies?.next ?? pkg?.devDependencies?.next);
}

/** The app folder the last Next build for Alto in `dir` named (node_modules/.alto/next.json), if it is still there. */
export function nextBuilt(dir) {
  try {
    const { app } = JSON.parse(readFileSync(join(dir, "node_modules/.alto/next.json"), "utf8"));
    return typeof app === "string" && existsSync(join(dir, app, "index.html")) ? join(dir, app) : undefined;
  } catch {
    return undefined;
  }
}

/** Where a build writes the app but Next's (whose distDir varies, so its build names its folder): the alto() Vite plugin's stage, and the usual folders. */
const BUILT = ["node_modules/.alto/dist", "dist", "build", "out"];

/**
 * The built app in `dir`, or undefined: for a Next app, only the folder its last build for Alto named
 * (node_modules/.alto/next.json); else, of BUILT's folders with an index.html, the one with the file written last, the
 * last build's (an app that dropped the alto() plugin, or took it up, leaves the other behind). The one place a command
 * finds a build (appRoot, secrets).
 */
export function findBuilt(dir) {
  const pkgPath = join(dir, "package.json");
  const pkg = existsSync(pkgPath) ? JSON.parse(readFileSync(pkgPath, "utf8")) : undefined;
  if (isNext(dir, pkg)) return nextBuilt(dir);
  const built = BUILT.map((d) => join(dir, d)).filter((d) => existsSync(join(d, "index.html")));
  return built.map((d) => ({ d, at: lastWrite(d) })).sort((a, b) => b.at - a.at)[0]?.d;
}

/**
 * When any file in `dir` (its bundles aside) was last written: a build that rewrites only what changed may leave
 * index.html as it was.
 * ctime, not mtime: a copy that keeps its source's times (cp -p, cpSync's preserveTimestamps) is still the newest write.
 */
function lastWrite(dir) {
  let at = 0;
  for (const e of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    // A bundle packed beside the app (dist/app.wbn) is no write of the app's build.
    if (e.isFile() && !/\.wbn$/i.test(e.name)) at = Math.max(at, statSync(join(e.parentPath, e.name)).ctimeMs);
  }
  return at;
}

/** Whether the page in `root` is unbuilt source: its index.html loads a script Vite would compile (/src/main.tsx). */
function isSource(root) {
  const html = new TextDecoder().decode(readPage(join(root, "index.html")));
  return /<script\b[^>]*\bsrc\s*=\s*["']?[^"'\s>]+\.(?:tsx?|jsx|mts|cts)(?:[?#][^"'\s>]*)?["'\s>]/i.test(html);
}

/** The built app in `dir`: findBuilt's, else `dir` itself with an index.html. */
export function appRoot(dir) {
  const root = findBuilt(dir) ?? (existsSync(join(dir, "index.html")) ? dir : undefined);
  if (root && isSource(root)) die(`${join(root, "index.html")} loads unbuilt source (a .ts, .tsx or .jsx script): build the app first, or name its build's folder.`);
  if (root) return root;
  die(`No index.html in ${dir} (or its ${BUILT.map((d) => `${d}/`).join(", ")}; a Next app's build for Alto names its folder in node_modules/.alto/next.json).`);
}

export function slotFor(dir, manifest) {
  const m = manifest?.json;
  return m?.short_name || m?.name ? String(m.short_name || m.name) : basename(dir);
}

// --- Packing folders into .wbn

/** Packs a folder into a .wbn with the app's own packer (packages/app-bundle/src/pack.ts). `built`: `root` is a build's output (appRoot). */
export function pack(root, built) {
  const files = packedFolder(root, built);
  console.error(`Packing ${files.length} files from ${relative(typedIn, root) || "."}`);
  return Buffer.from(packFiles(files));
}
