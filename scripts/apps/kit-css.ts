import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "../..");
const KIT = join(ROOT, "packages/ui/src/kit/all.css");
const PLAIN = join(ROOT, "packages/ui/src/kit/plain.css");

type Rule = { head: string; body: string | Rule[] };

/** Where the brace opened at `from` closes. The kit's strings hold no braces. */
function closing(css: string, from: number): number {
  for (let i = from, level = 0; i < css.length; i++) {
    if (css[i] === "{") level++;
    else if (css[i] === "}" && --level === 0) return i;
  }
  throw new Error("app-kit: a { is never closed");
}

/** The rules of a stylesheet without comments. */
function rulesOf(css: string): Rule[] {
  const rules: Rule[] = [];
  for (let i = 0; ; ) {
    const open = css.indexOf("{", i);
    if (open < 0) return rules;
    const end = closing(css, open);
    // What ends in a semicolon before it is an @import, which `read` has followed.
    const head = css.slice(i, open).split(";").pop()!.trim().replace(/\s+/g, " ");
    const body = css.slice(open + 1, end);
    rules.push({ head, body: /^@(media|supports|container|starting-style)\b/.test(head) ? rulesOf(body) : body.trim() });
    i = end + 1;
  }
}

/** A stylesheet with the ones it imports in their places, less their comments. A package's stay out: they are for components. */
function read(file: string, files: string[]): string {
  files.push(file);
  return readFileSync(file, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/@import\s+"([^"]+)";/g, (_, path: string) => (path.startsWith(".") ? read(join(dirname(file), path), files) : ""));
}

/** A list split at the commas outside of parentheses. */
function split(list: string): string[] {
  const parts = [""];
  let level = 0;
  for (const c of list) {
    if (c === "(") level++;
    if (c === ")") level--;
    if (c === "," && !level) parts.push("");
    else parts[parts.length - 1] += c;
  }
  return parts.map((p) => p.trim());
}

const classes = (selector: string) => [...selector.matchAll(/\.(-?[a-zA-Z_][\w-]*)/g)].map((m) => m[1]!);

/** A selector with only what `has` knows in its :is() lists, or nothing when it needs a class that isn't known. */
function known(selector: string, has: Set<string>): string | undefined {
  let gone = false;
  const kept = selector.replace(/:is\(([^()]*)\)/g, (_, list: string) => {
    const left = split(list).filter((one) => classes(one).every((c) => has.has(c)));
    gone ||= !left.length;
    return `:is(${left.join(", ")})`;
  });
  // What it is not may be anything.
  return !gone && classes(kept.replace(/:not\([^()]*\)/g, "")).every((c) => has.has(c)) ? kept : undefined;
}

function pick(rules: Rule[], has: Set<string>): Rule[] {
  return rules.flatMap(({ head, body }): Rule[] => {
    if (typeof body !== "string") {
      const within = pick(body, has);
      return within.length ? [{ head, body: within }] : [];
    }
    if (head.startsWith("@")) return [{ head, body }];
    const selectors = split(head).flatMap((s) => known(s, has) ?? []);
    return selectors.length ? [{ head: selectors.join(",\n"), body }] : [];
  });
}

const write = (rules: Rule[], pad = ""): string =>
  rules
    .map(({ head, body }) => {
      const inside = typeof body !== "string" ? write(body, `${pad}  `) : /[{}]/.test(body) ? `${pad}  ${body}` : body.split(/;\s*(?=[-\w]+\s*:|$)/).filter((d) => d.trim()).map((d) => `${pad}  ${d.trim().replace(/\s*\n\s*/g, " ")};`).join("\n");
      return `${pad}${head.replace(/\n/g, `\n${pad}`)} {\n${inside}\n${pad}}`;
    })
    .join("\n");

/** The kit's CSS with one name for each token, `--surface`, where the kit has `--kit-surface` too, for Alto's shell. Its theme is the system's. */
function ownTokens(rules: Rule[]): Rule[] {
  return rules.flatMap(({ head, body }): Rule[] => {
    if (head === ':root[data-theme="dark"]') return [];
    const to = head === ':root:not([data-theme="light"])' ? ":root" : head;
    if (typeof body !== "string") return [{ head: to, body: ownTokens(body) }];
    return [{ head: to, body: body.replace(/(--[\w-]+)\s*:\s*var\(--kit-([\w-]+)\);/g, (all, name: string, kit: string) => (name === `--${kit}` ? "" : all)).replaceAll("--kit-", "--").trim() }];
  });
}

const HEAD = `/*
 * Alto's kit: the tokens, light and dark, and the pieces. Made from the kit itself, so don't change it here: give a
 * token another value in /style.css, which comes after it.
 */
`;

export function stylesheet(guide: string, files: string[]): string {
  const used = new Set([...guide.matchAll(/class="([^"]+)"/g)].flatMap((m) => m[1]!.split(/\s+/)));
  const all = ownTokens(rulesOf(read(KIT, files) + read(PLAIN, files)));
  const named = new Set<string>();
  const note = (rules: Rule[]): void => rules.forEach(({ head, body }) => (typeof body !== "string" ? note(body) : head.startsWith("@") || classes(head).forEach((c) => named.add(c))));
  note(all);
  const missing = [...used].filter((c) => !named.has(c));
  if (missing.length) throw new Error(`skills/design.md uses classes the kit doesn't have: ${missing.join(", ")}`);
  let rules = pick(all, used);
  // What is named only by rules that are gone goes too.
  const styles = write(rules.filter(({ head }) => !/^@(keyframes|property|font-face)/.test(head)));
  rules = rules.filter(({ head }) => {
    const [, name] = /^@(?:keyframes|property)\s+([\w-]+)/.exec(head) ?? [];
    return !name || new RegExp(`(?<![\\w-])${name}(?![\\w-])`).test(styles);
  });
  return HEAD + write(rules).replace(/url\("[^"]*\/fonts\/([^"/]+)"\)/g, 'url("/__alto/fonts/$1")') + "\n";
}
