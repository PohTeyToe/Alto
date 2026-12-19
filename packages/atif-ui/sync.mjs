// node packages/atif-ui/sync.mjs <registry> [--commit <sha>]
// node packages/atif-ui/sync.mjs --source <assistant-ui checkout> --commit <sha>
//
// Copies trajectory-ui (assistant-ui's ATIF transcript, trajectory-ui-transcript, and every assistant-ui registry item it depends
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
// --source takes everything from an assistant-ui checkout at --commit, so all that source.json says is that commit's:
// the checkout must be at it with nothing changed (git status), and the script itself installs its dependencies
// (pnpm install --frozen-lockfile), builds its registry afresh (apps/registry/dist, which git ignores, so a build left
// there could be of anything) and reads the items from it, then checks the checkout is still unchanged. It also copies
// each dependency that is one of assistant-ui's own packages (cmdfold) from packages/<name>/src, files git tracks only,
// into src/<name>/, the copied files' imports of it pointed there, instead of installing it from npm: for a range the
// items name that npm doesn't have yet (cmdfold's next release). Run it again without --source once npm has it.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";

const ITEMS = ["trajectory-ui-transcript"];
const ASSISTANT_UI = /^https:\/\/r\.assistant-ui\.com\/(.+)\.json$/;
const root = import.meta.dirname;
const src = join(root, "src");

const args = process.argv.slice(2);
const flag = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const commit = flag("--commit");
const checkout = flag("--source");
let registry = args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--commit" && args[i - 1] !== "--source");
const USAGE = "usage: node packages/atif-ui/sync.mjs <https://r.assistant-ui.com | a registry build's folder> [--commit <sha>]\n   or: node packages/atif-ui/sync.mjs --source <assistant-ui checkout> --commit <sha>\n";
if (checkout ? registry !== undefined : !registry) {
  process.stderr.write(checkout ? `--source builds the checkout's registry itself: drop ${registry}.\n${USAGE}` : USAGE);
  process.exit(2);
}
if (checkout && !/^[0-9a-f]{7,40}$/.test(commit ?? "")) {
  process.stderr.write("--source takes everything from the checkout at one commit: name it (--commit <sha>, 7 hex digits or more).\n");
  process.exit(2);
}
/** git's answer in the checkout, trimmed. */
const git = (...a) => execFileSync("git", ["-C", checkout, ...a], { encoding: "utf8" }).trim();
if (checkout) {
  const unchanged = (when) => {
    const head = git("rev-parse", "HEAD");
    if (!head.startsWith(commit)) {
      process.stderr.write(`${checkout} is at ${head.slice(0, 10)}${when}, not ${commit}: check out ${commit} there, or name its commit.\n`);
      process.exit(1);
    }
    const changed = git("status", "--porcelain");
    if (changed) {
      process.stderr.write(`${checkout} has changes ${commit} doesn't${when}:\n${changed}\nCommit or drop them there, so what is copied is ${commit}.\n`);
      process.exit(1);
    }
  };
  unchanged("");
  // Its registry, built here from the commit: nothing of an earlier build is read.
  const run = (cmd, ...a) => execFileSync(cmd, a, { cwd: checkout, stdio: ["ignore", 2, 2] });
  registry = join(checkout, "apps/registry/dist");
  rmSync(registry, { recursive: true, force: true });
  run("pnpm", "install", "--frozen-lockfile");
  run("pnpm", "--filter", "@assistant-ui/shadcn-registry", "build");
  unchanged(" after its install and build");
}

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
// One of the checkout's packages, as the commit has it: its package.json and src/index.ts tracked by git.
const own = (name) => {
  const has = git("ls-files", "--", `packages/${name}/package.json`, `packages/${name}/src/index.ts`).split("\n");
  return has.length === 2 && JSON.parse(readFileSync(join(checkout, "packages", name, "package.json"), "utf8")).name === name;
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

// Each --source package's index.ts and the files it imports, nothing else (not its CLI), read before src/ goes: files
// the commit has (git tracks), never one git ignores.
const sourceFiles = new Map();
for (const name of sources) {
  const tracked = new Set(git("ls-files", "--", `packages/${name}/src`).split("\n"));
  const todo = ["index.ts"];
  for (const file of todo) {
    if (!tracked.has(`packages/${name}/src/${file}`)) throw new Error(`${name}'s index.ts imports ${file}, which ${commit} doesn't have (git doesn't track it in ${checkout}).`);
    const content = readFileSync(join(checkout, "packages", name, "src", file), "utf8");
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
  `${JSON.stringify({ registry: checkout ? "a registry build sync.mjs made at the commit" : /^https?:\/\//.test(registry) ? registry : "a local registry build", ...(commit && { commit }), ...(sources.length && { sources }), synced: new Date().toISOString().slice(0, 10), items: [...items.keys()].sort(), dependencies, files: [...files].sort() }, null, 2)}\n`,
);
writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
process.stdout.write(`Copied ${files.size} files of ${items.size} items. Their npm dependencies, in package.json: ${dependencies.join(", ")}. Run pnpm install.\n`);
