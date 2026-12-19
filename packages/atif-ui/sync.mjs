// node packages/atif-ui/sync.mjs <registry> [--commit <sha>] [--source <assistant-ui checkout> (with --commit)]
//
// Copies atif-ui (assistant-ui's ATIF transcript, atif-ui-transcript, and every assistant-ui registry item it depends
// on) into src/, the way `shadcn add` does: each file as the registry ships it in
// its radix style, at its path under components/assistant-ui/, with only `@/lib/utils` pointed at src/lib/utils.ts
// (alto-ui's cn). The items' CSS goes to styles.css, where it came from to source.json, and their npm dependencies to
// package.json: each at the range the item names, else the one package.json has, beside alto-ui (what src/lib/utils.ts
// re-exports); one no item needs any more goes.
//
// <registry> is where the items' JSON is: https://r.assistant-ui.com, or a folder of a registry build
// (apps/registry/dist in an assistant-ui checkout, after `pnpm --filter @assistant-ui/shadcn-registry build`). --commit
// names the assistant-ui commit that build is of. The script never edits a copied file by hand, so running it again
// with a newer registry is the whole update; check the diff and run `pnpm install` after. A new dependency no item gives
// a range for stops it before it writes anything: add it with `pnpm add --filter atif-ui <name>`, and run it again.
//
// --source copies each dependency that is one of assistant-ui's own packages (cmdfold) from that checkout's
// packages/<name>/src as --commit has it (git show, never the working tree, which may be on another commit or edited;
// --source needs --commit) into src/<name>/, the copied files' imports of it pointed there, instead of
// installing it from npm: for a range the items name that npm doesn't have yet (cmdfold's next release). Run it again
// without --source once npm has it.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";

const ITEMS = ["atif-ui-transcript"];
const ASSISTANT_UI = /^https:\/\/r\.assistant-ui\.com\/(.+)\.json$/;
const root = import.meta.dirname;
const src = join(root, "src");

const args = process.argv.slice(2);
const registry = args[0];
const commit = args.includes("--commit") ? args[args.indexOf("--commit") + 1] : undefined;
const checkout = args.includes("--source") ? args[args.indexOf("--source") + 1] : undefined;
if (!registry) {
  process.stderr.write("usage: node packages/atif-ui/sync.mjs <https://r.assistant-ui.com | a registry build's folder> [--commit <sha>] [--source <assistant-ui checkout>]\n");
  process.exit(2);
}
if (checkout && !commit) {
  process.stderr.write("--source copies the checkout's files as --commit has them: name the commit (--commit <sha>).\n");
  process.exit(2);
}
if (checkout) {
  try {
    execFileSync("git", ["-C", checkout, "rev-parse", "--verify", "--quiet", `${commit}^{commit}`], { stdio: "ignore" });
  } catch {
    process.stderr.write(`${checkout} has no commit ${commit}: fetch it there, and run this again.\n`);
    process.exit(1);
  }
}
/** A file of the checkout as --commit has it (a path from its root), or undefined when that commit has none. */
const atCommit = (path) => {
  try {
    return execFileSync("git", ["-C", checkout, "show", `${commit}:${path}`], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 64 << 20 });
  } catch {
    return undefined;
  }
};

async function item(name) {
  if (/^https?:\/\//.test(registry)) {
    const res = await fetch(`${registry.replace(/\/$/, "")}/${name}.json`);
    if (!res.ok) throw new Error(`${name}: ${res.status}`);
    return res.json();
  }
  return JSON.parse(readFileSync(join(registry, `${name}.json`), "utf8"));
}

// The items and, through registryDependencies, all of assistant-ui's they need.
const items = new Map();
const todo = [...ITEMS];
while (todo.length) {
  const name = todo.shift();
  if (items.has(name)) continue;
  const it = await item(name);
  items.set(name, it);
  for (const dep of it.registryDependencies ?? []) {
    const m = ASSISTANT_UI.exec(dep);
    if (!m) throw new Error(`${name} needs ${dep}, which isn't one of assistant-ui's items: add it by hand.`);
    todo.push(m[1]);
  }
}

const nameOf = (spec) => (spec.lastIndexOf("@") > 0 ? spec.slice(0, spec.lastIndexOf("@")) : spec);
const all = [...new Set([...items.values()].flatMap((it) => it.dependencies ?? []))].sort();
// The dependencies copied from the checkout's source (--source), and the rest, installed from npm.
const own = (name) => {
  const pkg = atCommit(`packages/${name}/package.json`);
  return pkg !== undefined && JSON.parse(pkg).name === name && atCommit(`packages/${name}/src/index.ts`) !== undefined;
};
const sources = checkout ? all.map(nameOf).filter(own) : [];
const dependencies = all.filter((spec) => !sources.includes(nameOf(spec)));
// package.json's dependencies: alto-ui and the items', each at the range the item names, else package.json's own.
const pkgPath = join(root, "package.json");
const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
const had = pkg.dependencies ?? {};
const ranged = dependencies.map((spec) => {
  const at = spec.lastIndexOf("@");
  return at > 0 ? [spec.slice(0, at), spec.slice(at + 1)] : [spec, had[spec]];
});
const unranged = ranged.filter(([, range]) => range === undefined).map(([name]) => name);
if (unranged.length) {
  process.stderr.write(`package.json has no version of ${unranged.join(", ")}, which no item gives a range for: add each with pnpm add --filter atif-ui <name>, and run this again.\n`);
  process.exit(1);
}
pkg.dependencies = Object.fromEntries([["alto-ui", had["alto-ui"] ?? "workspace:*"], ...ranged].sort(([a], [b]) => a.localeCompare(b)));

// Each --source package's index.ts and the files it imports, nothing else (not its CLI), read before src/ goes.
const sourceFiles = new Map();
for (const name of sources) {
  const todo = ["index.ts"];
  for (const file of todo) {
    const content = atCommit(`packages/${name}/src/${file}`);
    if (content === undefined) throw new Error(`${commit} has no packages/${name}/src/${file}, which ${name}'s index.ts imports.`);
    sourceFiles.set(`${name}/${file}`, content);
    for (const [, next] of content.matchAll(/from "\.\/([\w.-]+\.ts)"/g)) if (!todo.includes(next)) todo.push(next);
  }
}

rmSync(src, { recursive: true, force: true });
const files = new Set();
for (const it of items.values()) {
  for (const f of it.files ?? []) {
    const path = f.path.replace(/^components\/assistant-ui\//, "");
    const to = join(src, path);
    const utils = relative(dirname(to), join(src, "lib/utils"));
    mkdirSync(dirname(to), { recursive: true });
    let content = f.content.replaceAll('"@/lib/utils"', JSON.stringify(utils.startsWith(".") ? utils : `./${utils}`));
    for (const name of sources) {
      const index = relative(dirname(to), join(src, name, "index.ts"));
      content = content.replaceAll(`from "${name}"`, `from ${JSON.stringify(index.startsWith(".") ? index : `./${index}`)}`);
    }
    writeFileSync(to, content);
    files.add(path);
  }
}
for (const [path, content] of sourceFiles) {
  mkdirSync(dirname(join(src, path)), { recursive: true });
  writeFileSync(join(src, path), content);
  files.add(path);
}
mkdirSync(join(src, "lib"), { recursive: true });
writeFileSync(join(src, "lib/utils.ts"), '// What the copied files import as "@/lib/utils" (sync.mjs points them here): alto-ui\'s cn.\nexport { cn } from "alto-ui";\n');

// The items' CSS: a nested object, as shadcn's registry writes it.
const css = (rules, indent = "") =>
  Object.entries(rules)
    .map(([selector, body]) =>
      typeof body === "string" ? `${indent}${selector}: ${body};` : Object.keys(body).length ? `${indent}${selector} {\n${css(body, `${indent}  `)}\n${indent}}` : `${indent}${selector};`,
    )
    .join("\n");
const rules = Object.assign({}, ...[...items.values()].map((it) => it.css ?? {}));
// CSS takes @import only before any other rule.
const imports = Object.fromEntries(Object.entries(rules).filter(([selector]) => selector.startsWith("@import")));
const rest = Object.fromEntries(Object.entries(rules).filter(([selector]) => !selector.startsWith("@import")));
writeFileSync(
  join(root, "styles.css"),
  `/* atif-ui's CSS, from its registry items (sync.mjs writes this file). An app imports it after alto-ui/styles.css. */\n${css(imports)}\n@source "./src";\n${css(rest)}\n`,
);

writeFileSync(
  join(root, "source.json"),
  `${JSON.stringify({ registry: /^https?:\/\//.test(registry) ? registry : "a local registry build", ...(commit && { commit }), ...(sources.length && { sources }), synced: new Date().toISOString().slice(0, 10), items: [...items.keys()].sort(), dependencies, files: [...files].sort() }, null, 2)}\n`,
);
writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
process.stdout.write(`Copied ${files.size} files of ${items.size} items. Their npm dependencies, in package.json: ${dependencies.join(", ")}. Run pnpm install.\n`);
