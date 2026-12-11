// @assistant-ui/appos-host and @assistant-ui/appos as a site installs them: what their install runs, and their built
// dist/ in a folder outside this repo, with only what their package.json brings (publishConfig's exports in place of
// the in-repo ones, as pnpm pack does).
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const host = join(import.meta.dirname, "../../packages/appos-host");
const client = join(import.meta.dirname, "../../packages/appos-client");
const packages = [host, client].map((dir) => ({ dir, pkg: JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) }));

/** The folder of package `name` as Node finds it from `from` (by node_modules, not `exports`, which may hide package.json). */
function tryDir(from: string, name: string): string | undefined {
  for (let dir = from; ; dir = dirname(dir)) {
    const candidate = join(dir, "node_modules", name);
    if (existsSync(join(candidate, "package.json"))) return realpathSync(candidate);
    if (dir === dirname(dir)) return undefined;
  }
}

function packageDir(from: string, name: string): string {
  const dir = tryDir(from, name);
  if (!dir) throw new Error(`${name} isn't installed from ${from}`);
  return dir;
}

describe("installing @assistant-ui/appos-host and @assistant-ui/appos", () => {
  it("runs no install script: pnpm 10+ stops a fresh install on one until the site approves it", () => {
    // Each package the install brings, by its dependencies and optional dependencies, from where it is installed here.
    const scripts: string[] = [];
    const seen = new Set<string>();
    const walk = (from: string, deps: Record<string, string> = {}, optional: Record<string, string> = {}) => {
      for (const name of [...Object.keys(deps), ...Object.keys(optional)]) {
        // An optional dependency for another platform isn't installed.
        if (name in optional && !(name in deps) && !tryDir(from, name)) continue;
        const dir = packageDir(from, name);
        if (seen.has(dir)) continue;
        seen.add(dir);
        const dep = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
        const run = ["preinstall", "install", "postinstall"].filter((s) => dep.scripts?.[s]);
        // npm and pnpm run node-gyp for a binding.gyp with no install script.
        if (!run.length && existsSync(join(dir, "binding.gyp"))) run.push("binding.gyp");
        if (run.length) scripts.push(`${name} (${run.join(", ")})`);
        walk(dir, dep.dependencies, dep.optionalDependencies);
      }
    };
    for (const { dir, pkg } of packages) walk(dir, pkg.dependencies, pkg.optionalDependencies);
    expect(scripts).toEqual([]);
  });
});

describe("dist/ in a site's node_modules", () => {
  // The site: a folder outside this repo whose node_modules holds the package's dist/ and package.json, and its
  // dependencies linked from here. No react.
  let site: string;
  beforeAll(async () => {
    site = mkdtempSync(join(tmpdir(), "appos-host-site-"));
    const { build } = await import("vite");
    const { writeFileSync } = await import("node:fs");
    for (const { dir, pkg } of packages) {
      const installed = join(site, "node_modules", pkg.name);
      await build({ configFile: join(dir, "vite.config.ts"), logLevel: "silent", build: { outDir: join(installed, "dist") } });
      const { publishConfig, ...published } = pkg;
      writeFileSync(join(installed, "package.json"), JSON.stringify({ ...published, ...publishConfig }));
      for (const name of Object.keys(pkg.dependencies)) {
        if (existsSync(join(site, "node_modules", name))) continue;
        mkdirSync(dirname(join(site, "node_modules", name)), { recursive: true });
        symlinkSync(packageDir(dir, name), join(site, "node_modules", name), "dir");
      }
    }
  }, 120_000);
  afterAll(() => rmSync(site, { recursive: true, force: true }));

  /** Runs `code` as an ES module in the site, in a node that reaches only the site's node_modules. */
  const run = (code: string) =>
    spawnSync(process.execPath, ["--input-type=module", "-e", code], { cwd: site, encoding: "utf8", env: { ...process.env, NODE_PATH: "" } });

  it("builds a page that embeds an app with embedApp and no React installed, and the page loads no React", async () => {
    const { writeFileSync } = await import("node:fs");
    const { build } = await import("vite");
    writeFileSync(join(site, "index.html"), '<!doctype html><iframe id="app"></iframe><script type="module" src="/main.ts"></script>');
    writeFileSync(join(site, "main.ts"), 'import { embedApp } from "@assistant-ui/appos-host";\nembedApp(document.getElementById("app") as HTMLIFrameElement, { src: "/app.wbn" });\n');
    const out = await build({ root: site, configFile: false, logLevel: "silent", build: { outDir: join(site, "dist") } });
    const modules = (Array.isArray(out) ? out : [out]).flatMap((o) => ("output" in o ? o.output : [])).flatMap((c) => (c.type === "chunk" ? c.moduleIds : []));
    expect(modules.some((m) => m.includes("embed"))).toBe(true);
    expect(modules.filter((m) => /react/.test(m))).toEqual([]);
  });

  it("the appos-pack bin runs from dist/ with what the package brings", () => {
    const { bin } = JSON.parse(readFileSync(join(site, "node_modules/@assistant-ui/appos/package.json"), "utf8"));
    const r = spawnSync(process.execPath, [join(site, "node_modules/@assistant-ui/appos", bin["appos-pack"]), "--help"], { cwd: site, encoding: "utf8" });
    expect(r.stderr).toBe("");
    expect(r.stdout).toMatch(/^Usage: appos-pack <dir>/);
  });

  it("withAppOS points next.config at the installed adapter, which loads its bundler (esbuild-wasm) from the package's dependencies", () => {
    const r = run(`import { withAppOS } from "@assistant-ui/appos/next";
      const { adapterPath } = withAppOS({}, { out: "dist/app.wbn" });
      console.log(adapterPath === (await import("node:url")).fileURLToPath(import.meta.resolve("@assistant-ui/appos/next")));`);
    expect(r.stderr).toBe("");
    expect(r.stdout.trim()).toBe("true");
  });
});
