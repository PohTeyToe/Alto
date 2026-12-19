// The shell draws its header's bars and menus with the kit's tokens (packages/ui/src/kit/shared.css, --kit-*), by name:
// this refuses one pasted into workers/dashboard/src/styles.css as its value instead (a shadow, the menu's glass or
// its blur), which drifts from the kit the day the kit changes. The other tokens (a common color, the easing curve) are
// left out: the shell has its own uses of those values. Also: the toasts' classes all in toasts.css (below). Exits 1
// naming each.
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const shared = readFileSync(join(root, "packages/ui/src/kit/shared.css"), "utf8");
const shell = readFileSync(join(root, "workers/dashboard/src/styles.css"), "utf8");
const tokens = new Map();
for (const [, name, value] of shared.matchAll(/^\s*(--kit-[\w-]+):\s*([^;]+);/gm)) {
  const v = value.trim().toLowerCase();
  if (/^--kit-(glass|shadow-|menu-blur)/.test(name)) tokens.set(v, name);
}
let bad = 0;
shell.split("\n").forEach((line, i) => {
  const code = line.replace(/\/\*.*?\*\//g, "").toLowerCase();
  for (const [v, name] of tokens)
    if (code.includes(v)) {
      bad++;
      console.error(`workers/dashboard/src/styles.css:${i + 1}: ${v} is the kit's ${name}: use var(${name})`);
    }
});
// The kit's toasts are drawn by toasts.css alone (a page without kit.css shows them too, such as the shell): every class
// toasts.tsx gives is defined there.
const toastsTsx = readFileSync(join(root, "packages/ui/src/kit/toasts.tsx"), "utf8");
const toastsCss = readFileSync(join(root, "packages/ui/src/kit/toasts.css"), "utf8");
const used = new Set([
  ...[...toastsTsx.matchAll(/className="([^"]+)"/g)].flatMap((m) => m[1].split(/\s+/)),
  ...[...toastsTsx.matchAll(/cx\(([^)]*)\)/g)].flatMap((m) => [...m[1].matchAll(/"([\w-]+)"/g)].map((n) => n[1])),
]);
for (const name of used)
  if (!new RegExp(`\\.${name}(?![\\w-])`).test(toastsCss)) {
    bad++;
    console.error(`packages/ui/src/kit/toasts.tsx: class ${name} isn't in toasts.css, which alone draws the toasts`);
  }
process.exit(bad ? 1 : 0);
