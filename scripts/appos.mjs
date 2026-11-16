#!/usr/bin/env node
// appos: send an app to a running appOS. Zero dependencies (Node 18+), so it
// also runs on machines without this repo:
//   curl -fsSL "$APPOS_URL/__appos/cli.mjs" -o appos.mjs && node appos.mjs push .
//
//   appos push <dir|file.wbn> [--name <slot>] [--url <appos>] [--token <t>] [--no-build]
//
// A folder is built first if it has a package.json "build" script (or a
// vite.config.* when run from the appOS repo), then dist/ (or build/, out/,
// or the folder itself) is uploaded and bundled into a .wbn by appOS.
// Pushing the same slot again updates that app in place.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const SKIP = new Set(["node_modules", ".git", ".DS_Store"]);

function usage(code = 1) {
  console.error(
    "usage: appos push <dir|file.wbn> [--name <slot>] [--url <appos-url>] [--token <token>] [--no-build]\n" +
      "  token: --token, $APPOS_TOKEN, or .appos-token in the appOS repo\n" +
      "  url:   --url, $APPOS_URL, default http://localhost:10031",
  );
  process.exit(code);
}

function parseArgs(argv) {
  const out = { _: [], build: true };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--no-build") out.build = false;
    else if (a === "-h" || a === "--help") usage(0);
    else if (a.startsWith("--")) {
      const [k, v] = a.includes("=") ? a.slice(2).split(/=(.*)/s) : [a.slice(2), argv[++i]];
      if (v === undefined) usage();
      out[k] = v;
    } else out._.push(a);
  }
  return out;
}

function findToken(flag) {
  if (flag) return flag;
  if (process.env.APPOS_TOKEN) return process.env.APPOS_TOKEN.trim();
  for (const dir of [resolve(here, ".."), process.cwd()]) {
    const f = join(dir, ".appos-token");
    if (existsSync(f)) return readFileSync(f, "utf8").trim();
  }
  console.error("No token. Set APPOS_TOKEN (see .appos-token in the appOS repo) or pass --token.");
  process.exit(1);
}

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    if (SKIP.has(name) || name.startsWith(".")) return [];
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

function run(cmd, args, cwd) {
  console.error(`$ ${[cmd, ...args].join(" ")}`);
  execFileSync(cmd, args, { cwd, stdio: ["ignore", "inherit", "inherit"] });
}

function build(dir) {
  const pkgPath = join(dir, "package.json");
  if (existsSync(pkgPath)) {
    const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
    if (pkg.scripts?.build) {
      const pm = existsSync(join(dir, "pnpm-lock.yaml"))
        ? "pnpm"
        : existsSync(join(dir, "yarn.lock"))
          ? "yarn"
          : existsSync(join(dir, "bun.lockb")) || existsSync(join(dir, "bun.lock"))
            ? "bun"
            : "npm";
      run(pm, ["run", "build"], dir);
      return;
    }
  }
  // Example apps in the appOS repo have a vite.config.ts and use the repo's Vite.
  const config = ["vite.config.ts", "vite.config.js", "vite.config.mjs"]
    .map((f) => join(dir, f))
    .find(existsSync);
  const vite = resolve(here, "../node_modules/vite/bin/vite.js");
  if (config && existsSync(vite)) run(process.execPath, [vite, "build", "--config", config, "--logLevel", "warn"], dir);
}

function appRoot(dir) {
  for (const sub of ["dist", "build", "out"]) {
    if (existsSync(join(dir, sub, "index.html"))) return join(dir, sub);
  }
  if (existsSync(join(dir, "index.html"))) return dir;
  console.error(`No index.html in ${dir} (or its dist/, build/, out/).`);
  process.exit(1);
}

function slotFor(dir, root) {
  for (const f of ["manifest.webmanifest", "manifest.json"]) {
    const p = join(root, f);
    if (!existsSync(p)) continue;
    try {
      const m = JSON.parse(readFileSync(p, "utf8"));
      if (m.short_name || m.name) return String(m.short_name || m.name);
    } catch {}
  }
  return basename(dir);
}

async function push(target, opts) {
  const url = (opts.url ?? process.env.APPOS_URL ?? "http://localhost:10031").replace(/\/+$/, "");
  const token = findToken(opts.token);
  const base = process.env.INIT_CWD ?? process.cwd();
  const path = resolve(base, target);
  if (!existsSync(path)) {
    console.error(`Not found: ${path}`);
    process.exit(1);
  }

  let body;
  let headers = { authorization: `Bearer ${token}` };
  let slot = opts.name;
  if (statSync(path).isFile()) {
    if (!path.toLowerCase().endsWith(".wbn")) usage();
    slot ??= basename(path).replace(/\.wbn$/i, "");
    body = readFileSync(path);
    headers["content-type"] = "application/webbundle";
  } else {
    if (opts.build) build(path);
    const root = appRoot(path);
    slot ??= slotFor(path, root);
    const files = walk(root).map((f) => ({
      path: "/" + relative(root, f).split(sep).join("/"),
      data: readFileSync(f).toString("base64"),
    }));
    console.error(`Uploading ${files.length} files from ${relative(base, root) || "."}`);
    body = JSON.stringify({ slot, files });
    headers["content-type"] = "application/json";
  }

  const res = await fetch(`${url}/__appos/push?slot=${encodeURIComponent(slot)}`, {
    method: "POST",
    headers,
    body,
  }).catch((e) => {
    console.error(`Could not reach appOS at ${url}: ${e.cause?.message ?? e.message}`);
    process.exit(1);
  });
  const text = await res.text();
  let out;
  try {
    out = JSON.parse(text);
  } catch {
    out = { message: text };
  }
  if (res.status === 200) {
    console.log(`${out.status === "updated" ? "Updated" : "Installed"} ${out.name} → ${url}/apps/${out.appId}`);
  } else if (res.status === 202) {
    console.log(out.message);
  } else {
    console.error(`appOS: ${res.status} ${out.message ?? out.error ?? text}`);
    process.exit(1);
  }
}

const [cmd, ...rest] = process.argv.slice(2);
const opts = parseArgs(rest);
if (cmd === "push" && opts._.length === 1) await push(opts._[0], opts);
else usage();
