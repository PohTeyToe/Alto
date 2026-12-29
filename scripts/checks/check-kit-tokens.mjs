// The kit's tokens, stylesheets and shared pieces as Alto's shell uses them (--kit-*). Four checks:
//   - a token pasted into the shell's stylesheet as its value instead of named (a shadow, the menu's glass
//     or its blur), which drifts from the kit the day the kit changes. The other tokens (a common color, the easing
//     curve) are left out: the shell has its own uses of those values;
//   - every class the kit's toasts and Notice give defined in their own stylesheets, which alone draw them;
//   - the shared tokens' two dark blocks (a dark device; the shell's own dark, data-theme) setting the same --kit-* tokens
//     to the same values, each once;
//   - every kit stylesheet (aside from the entrypoints) @imported once across the base kit and the full kit.
// Exits 1 naming each problem.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";

const root = join(import.meta.dirname, "../..");
const shared = readFileSync(join(root, "packages/ui/src/kit/shared.css"), "utf8");
const shell = readFileSync(join(root, "workers/dashboard/src/tailwind.css"), "utf8");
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
      console.error(`workers/dashboard/src/tailwind.css:${i + 1}: ${v} is the kit's ${name}: use var(${name})`);
    }
});
// The kit's toasts and Notice are each drawn by a sheet of their own (a page without kit.css shows them too, such as the
// shell): every class the piece gives is defined there. What Fold gives is sidebar.css's, and only closing needs it.
for (const piece of ["toasts", "notice"]) {
  const tsx = readFileSync(join(root, `packages/ui/src/kit/${piece}.tsx`), "utf8");
  const css = readFileSync(join(root, `packages/ui/src/kit/${piece}.css`), "utf8");
  const used = new Set([
    ...[...tsx.matchAll(/className="([^"]+)"/g)].flatMap((m) => m[1].split(/\s+/)),
    ...[...tsx.matchAll(/cx\(([^)]*)\)/g)].flatMap((m) => [...m[1].matchAll(/"([\w-]+)"/g)].map((n) => n[1])),
  ]);
  for (const name of used)
    if (!new RegExp(`\\.${name}(?![\\w-])`).test(css)) {
      bad++;
      console.error(`packages/ui/src/kit/${piece}.tsx: class ${name} isn't in ${piece}.css, which alone draws it`);
    }
}
// Dark comes two ways (the device, for an app; the shell's own choice, data-theme): both of shared.css's dark blocks
// set the same --kit-* tokens to the same values, each once.
const darkBlock = (re) => {
  const m = re.exec(shared);
  if (!m) return undefined;
  const names = [...m[1].matchAll(/(--kit-[\w-]+):\s*([^;]+);/g)].map((d) => [d[1], d[2].trim()]);
  return names;
};
const device = darkBlock(/:root:not\(\[data-theme="light"\]\)\s*\{([^}]*)\}/);
const chosen = darkBlock(/:root\[data-theme="dark"\]\s*\{([^}]*)\}/);
if (!device || !chosen) {
  bad++;
  console.error("packages/ui/src/kit/shared.css: its two dark blocks (device, data-theme) aren't both there");
} else {
  for (const [label, block] of [["device dark", device], ["data-theme dark", chosen]]) {
    const seen = new Set();
    for (const [name] of block) {
      if (seen.has(name)) {
        bad++;
        console.error(`packages/ui/src/kit/shared.css: ${name} is set twice in its ${label} block`);
      }
      seen.add(name);
    }
  }
  const a = new Map(device), b = new Map(chosen);
  for (const name of new Set([...a.keys(), ...b.keys()]))
    if (a.get(name) !== b.get(name)) {
      bad++;
      console.error(`packages/ui/src/kit/shared.css: ${name} is ${a.get(name) ?? "not set"} for a dark device but ${b.get(name) ?? "not set"} for the shell's dark: set it the same in both`);
    }
}
const kitDir = join(root, "packages/ui/src/kit");
const entrypoints = new Set(["kit.css", "all.css", "plain.css"]);
const sheets = new Set(
  readdirSync(kitDir, { recursive: true })
    .map((f) => f.replaceAll("\\", "/"))
    .filter((f) => f.endsWith(".css") && !entrypoints.has(f)),
);
const importsIn = (file) => {
  const css = readFileSync(join(kitDir, file), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  return [...css.matchAll(/@import\s+["'](\.\/[^"']+)["']/g)].map((m) =>
    posix.normalize(posix.join(posix.dirname(file), m[1])),
  );
};
const kitImports = new Map();
const seenInKit = new Set(["kit.css"]);
const walkKit = (file) => {
  for (const next of importsIn(file)) {
    kitImports.set(next, (kitImports.get(next) ?? 0) + 1);
    if (!seenInKit.has(next) && existsSync(join(kitDir, next))) {
      seenInKit.add(next);
      walkKit(next);
    }
  }
};
walkKit("kit.css");
const allImports = new Map();
let allKitCount = 0;
for (const next of importsIn("all.css")) {
  if (next === "kit.css") {
    allKitCount++;
    continue;
  }
  allImports.set(next, (allImports.get(next) ?? 0) + 1);
}
if (allKitCount !== 1) {
  bad++;
  console.error(
    allKitCount === 0
      ? 'packages/ui/src/kit/all.css: missing @import "./kit.css"'
      : `packages/ui/src/kit/all.css: imports ./kit.css ${allKitCount === 2 ? "twice" : `${allKitCount} times`}`,
  );
}
for (const file of [...new Set([...sheets, ...kitImports.keys(), ...allImports.keys()])].sort()) {
  const inKit = kitImports.get(file) ?? 0;
  const inAll = allImports.get(file) ?? 0;
  if (!sheets.has(file)) {
    bad++;
    console.error(
      entrypoints.has(file)
        ? `packages/ui/src/kit/${file}: entrypoint imported in ${inKit ? "kit.css" : "all.css"}`
        : `packages/ui/src/kit/${file}: imported in ${inKit ? "kit.css" : "all.css"}, but missing on disk`,
    );
    continue;
  }
  if (!inKit && !inAll) {
    bad++;
    console.error(`packages/ui/src/kit/${file}: missing from kit.css and all.css`);
  }
  if (inKit && inAll) {
    bad++;
    console.error(`packages/ui/src/kit/${file}: imported in both kit.css and all.css`);
  }
  if (inKit > 1) {
    bad++;
    console.error(`packages/ui/src/kit/${file}: imported ${inKit === 2 ? "twice" : `${inKit} times`} in kit.css's @import tree`);
  }
  if (inAll > 1) {
    bad++;
    console.error(`packages/ui/src/kit/${file}: imported ${inAll === 2 ? "twice" : `${inAll} times`} in all.css`);
  }
}
process.exit(bad ? 1 : 0);
