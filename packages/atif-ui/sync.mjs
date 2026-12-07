// node packages/atif-ui/sync.mjs <registry> [--commit <sha>]
//
// Copies atif-ui (assistant-ui's ATIF blocks: atif-ui-trace, atif-ui-trace-header, atif-ui-waterfall, and every
// assistant-ui registry item they depend on) into src/, the way `shadcn add` does: each file as the registry ships it in
// its radix style, at its path under components/assistant-ui/, with only `@/lib/utils` pointed at src/lib/utils.ts
// (appos-ui's cn). The items' CSS goes to styles.css, and where it came from to source.json.
//
// <registry> is where the items' JSON is: https://r.assistant-ui.com, or a folder of a registry build
// (apps/registry/dist in an assistant-ui checkout, after `pnpm --filter @assistant-ui/shadcn-registry build`). --commit
// names the assistant-ui commit that build is of. The script never edits a copied file by hand, so running it again
// with a newer registry is the whole update; check the diff and the items' npm dependencies (it prints them) after.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";

const ITEMS = ["atif-ui-trace", "atif-ui-trace-header", "atif-ui-waterfall"];
const ASSISTANT_UI = /^https:\/\/r\.assistant-ui\.com\/(.+)\.json$/;
const root = import.meta.dirname;
const src = join(root, "src");

const args = process.argv.slice(2);
const registry = args[0];
const commit = args.includes("--commit") ? args[args.indexOf("--commit") + 1] : undefined;
if (!registry) {
  process.stderr.write("usage: node packages/atif-ui/sync.mjs <https://r.assistant-ui.com | a registry build's folder> [--commit <sha>]\n");
  process.exit(2);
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

rmSync(src, { recursive: true, force: true });
const files = new Set();
for (const it of items.values()) {
  for (const f of it.files ?? []) {
    const path = f.path.replace(/^components\/assistant-ui\//, "");
    const to = join(src, path);
    const utils = relative(dirname(to), join(src, "lib/utils"));
    mkdirSync(dirname(to), { recursive: true });
    writeFileSync(to, f.content.replaceAll('"@/lib/utils"', JSON.stringify(utils.startsWith(".") ? utils : `./${utils}`)));
    files.add(path);
  }
}
mkdirSync(join(src, "lib"), { recursive: true });
writeFileSync(join(src, "lib/utils.ts"), '// What the copied files import as "@/lib/utils" (sync.mjs points them here): appos-ui\'s cn.\nexport { cn } from "appos-ui";\n');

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
  `/* atif-ui's CSS, from its registry items (sync.mjs writes this file). An app imports it after appos-ui/styles.css. */\n${css(imports)}\n@source "./src";\n${css(rest)}\n`,
);

const dependencies = [...new Set([...items.values()].flatMap((it) => it.dependencies ?? []))].sort();
writeFileSync(
  join(root, "source.json"),
  `${JSON.stringify({ registry: /^https?:\/\//.test(registry) ? registry : "a local registry build", ...(commit && { commit }), synced: new Date().toISOString().slice(0, 10), items: [...items.keys()].sort(), dependencies, files: [...files].sort() }, null, 2)}\n`,
);
process.stdout.write(`Copied ${files.size} files of ${items.size} items. Their npm dependencies (package.json must have each): ${dependencies.join(", ")}\n`);
