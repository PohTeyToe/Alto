#!/usr/bin/env node
// What a change can break, typechecked: the pre-push hook's (scripts/pre-push.sh) and pnpm land's (scripts/land.mjs).
// The programs of `pnpm typecheck` (package.json), each one checked when a file it reads changed (tsc
// --listFilesOnly: its own files and every workspace package it imports, so a package's dependents come with it); a
// TypeScript file or package.json none of them reads (added or removed) checks each that reads its package. A changed
// root config (package.json, the lockfile, pnpm-workspace.yaml, any tsconfig) checks them all. They run side by side.
//   node scripts/typecheck-changed.mjs <base> [<head>]   what base..head changed (head: the working tree); all of them
//                                                        when base isn't a commit here
import { execFile, execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

// The on-disk spelling: a worktree reached through ~/Code on a case-insensitive disk would give tsc two names per file (TS1149).
const ROOT = realpathSync.native(execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim());

/** A command's exit code and output; never throws. */
export function exec(cmd, args, env) {
  return new Promise((resolve) => {
    execFile(cmd, args, { cwd: ROOT, env: { ...process.env, ...env }, maxBuffer: 64 << 20 }, (err, stdout, stderr) =>
      resolve({ code: err ? (typeof err.code === "number" ? err.code : 1) : 0, out: `${stdout}${stderr}`, stdout }),
    );
  });
}

/** The workspace's package folders (pnpm-workspace.yaml), "." the root's. */
function workspacePackages() {
  const globs = [];
  let inPackages = false;
  for (const line of readFileSync(join(ROOT, "pnpm-workspace.yaml"), "utf8").split("\n")) {
    if (/^\S/.test(line)) inPackages = line.startsWith("packages:");
    const m = inPackages && /^\s+-\s+["']?([^"'#\s]+)["']?/.exec(line);
    if (m) globs.push(m[1]);
  }
  const expand = (parts, at) => {
    if (!parts.length) return existsSync(join(ROOT, at, "package.json")) ? [at] : [];
    const [first, ...rest] = parts;
    if (first !== "*") return expand(rest, join(at, first));
    if (!existsSync(join(ROOT, at))) return [];
    return readdirSync(join(ROOT, at), { withFileTypes: true }).filter((d) => d.isDirectory()).flatMap((d) => expand(rest, join(at, d.name)));
  };
  return [...new Set(globs.flatMap((g) => (g === "." ? ["."] : expand(g.split("/"), ""))))];
}

/** The package a path is in: the deepest package folder above it. */
function packageOf(path, packages) {
  let best = ".";
  for (const p of packages) if (p !== "." && (path === p || path.startsWith(`${p}/`)) && p.length > best.length) best = p;
  return best;
}

/** `pnpm typecheck`'s programs, as the tsc arguments package.json gives each. */
export function programs() {
  const script = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).scripts.typecheck;
  return script.split("&&").map((part) => {
    const args = part.trim().split(/\s+/);
    if (args[0] !== "tsc") throw new Error(`typecheck-changed: package.json's typecheck has a part that isn't tsc: ${part.trim()}`);
    return { name: args.includes("-p") ? args[args.indexOf("-p") + 1] : ".", args: args.slice(1) };
  });
}

export const TSC = join(ROOT, "node_modules", ".bin", "tsc");
const CODE = /\.(ts|tsx|mts|cts)$/;
export const ROOT_CONFIG = /^(package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml)$|(^|\/)tsconfig[^/]*\.json$/;

/** Each program with the files it reads (repo-relative, outside node_modules) and the packages they're in. */
async function withFiles(list, packages) {
  return Promise.all(
    list.map(async (p) => {
      const r = await exec(TSC, [...p.args, "--listFilesOnly"]);
      if (r.code !== 0) return { ...p, all: true };
      const files = new Set(
        r.stdout
          .split("\n")
          .filter((f) => f && !f.includes("/node_modules/"))
          .map((f) => relative(ROOT, f)),
      );
      return { ...p, files, packages: new Set([...files].map((f) => packageOf(f, packages))) };
    }),
  );
}

/** The programs, each with what it reads in this tree: what affected() takes, to read the tree once for several. */
export async function readers() {
  const packages = workspacePackages();
  return { packages, read: await withFiles(programs(), packages) };
}

/** The programs changed files can break: all of them for a root config. */
export async function affected(changed, tree) {
  if (changed.some((f) => ROOT_CONFIG.test(f))) return { list: programs(), why: "root config changed" };
  const { packages, read } = tree ?? (await readers());
  // A file no program reads (added, removed, or no program's yet) is its package's: every program that reads that package.
  const unread = changed.filter((f) => (CODE.test(f) || f.endsWith("package.json")) && !read.some((p) => p.files?.has(f)));
  const hit = read.filter((p) => p.all || changed.some((f) => p.files.has(f)) || unread.some((f) => p.packages.has(packageOf(f, packages))));
  return { list: hit, why: "" };
}

export async function typecheck(list) {
  const results = await Promise.all(list.map(async (p) => ({ p, r: await exec(TSC, p.args) })));
  const failed = results.filter(({ r }) => r.code !== 0);
  if (failed.length) throw new Error(`typecheck failed:\n${failed.map(({ p, r }) => `tsc ${p.args.join(" ")}\n${r.out.trim()}`).join("\n\n")}`);
}

export const names = (list) => list.map((p) => p.name).join(", ") || "nothing";

export async function changedFiles(from, to) {
  const args = to ? ["diff", "--name-only", "--no-renames", from, to] : ["diff", "--name-only", "--no-renames", from];
  const r = await exec("git", args);
  if (r.code !== 0) throw new Error(`git diff failed:\n${r.out.trim()}`);
  return r.stdout.split("\n").filter(Boolean);
}


if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [base, head] = process.argv.slice(2);
  try {
    const known = base && /[^0]/.test(base) && (await exec("git", ["cat-file", "-e", `${base}^{commit}`])).code === 0;
    const { list, why } = known ? await affected(await changedFiles(base, head)) : { list: programs(), why: "no base to compare" };
    await typecheck(list);
    console.log(`typecheck: ${names(list)}${why ? ` (${why})` : ""}`);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
