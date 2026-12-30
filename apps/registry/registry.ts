// The kit as a shadcn registry: an item for each of its pieces and of the widgets made of them,
// which `npx shadcn add <url>` copies into a project. Made from their own source at each build, so it is
// never behind it.
//
// A piece's item has the example the page shows and needs the kit's modules it is made of, each an item of its own
// (`kit-<module>`). Each import from the kit's index goes to the module that has what it names, so a piece brings only what it needs. Modules that need each other are one item.
// Everything lands in components/alto, and all imports are relative: no alias has to be set up.
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, join, relative, resolve } from "node:path";
import { compile } from "tailwindcss";
import { parseSync, type ESTree } from "vite";
import { COMPONENTS, DATA, MOTION } from "../kit/shared/pieces.ts";
import { HOME } from "./src/home.ts";
import { WIDGETS } from "./src/widgets/list.ts";

const REPO = resolve(import.meta.dirname, "../..");
const UI = join(REPO, "packages/ui");
const KIT = join(UI, "src/kit");
const EXAMPLES = join(REPO, "apps/kit/src/examples");
const OURS = join(import.meta.dirname, "src/widgets");
const INDEX = join(KIT, "index.tsx");
const FOLDER = "@components/alto";

export interface Item {
  $schema: string;
  name: string;
  type: "registry:block" | "registry:lib" | "registry:style";
  title: string;
  description: string;
  dependencies: string[];
  registryDependencies: string[];
  files: { path: string; type: "registry:file"; target: string; content: string }[];
}

const json = (file: string) => JSON.parse(readFileSync(file, "utf8")) as Record<string, any>;
/** alto-ui's own names for its files, as its package.json exports them. */
const ui = createRequire(join(UI, "package.json"));
const VERSIONS: Record<string, string> = Object.assign({}, ...["package.json", "packages/ui/package.json"].map((f) => {
  const { dependencies, devDependencies, peerDependencies } = json(join(REPO, f));
  return { ...peerDependencies, ...devDependencies, ...dependencies };
}));
const FONTS = ["@fontsource-variable/geist", "@fontsource-variable/geist-mono"];

/** The file an import names, for one of the repo's own; none for a package. */
function fileOf(from: string, spec: string): string | undefined {
  spec = spec.replace(/\?raw$/, "");
  const none = new Error(`registry: ${relative(REPO, from)} imports ${spec}, which isn't there.`);
  if (spec.startsWith("alto-ui")) {
    try {
      return ui.resolve(spec);
    } catch {
      throw none;
    }
  }
  if (!spec.startsWith(".")) return;
  const path = resolve(dirname(from), spec);
  for (const end of ["", ".ts", ".tsx"]) {
    try {
      readFileSync(path + end);
      return path + end;
    } catch {
      // The next ending.
    }
  }
  throw none;
}

const parse = (file: string, source: string) => {
  const { program, module, errors } = parseSync(file, source);
  if (errors.length) throw new Error(`registry: ${relative(REPO, file)} doesn't parse: ${errors[0]!.message}`);
  return { program, module };
};

const EXPORTS = new Map<string, Map<string, string>>();
/** Which module defines each name a file exports, following re-exports to where it is kept. */
function exportsOf(file: string): Map<string, string> {
  const cached = EXPORTS.get(file);
  if (cached) return cached;
  const own = new Map<string, string>();
  EXPORTS.set(file, own);
  for (const exp of parse(file, readFileSync(file, "utf8")).module.staticExports) {
    for (const entry of exp.entries) {
      const name = entry.exportName.name;
      if (entry.moduleRequest) {
        const next = fileOf(file, entry.moduleRequest.value);
        if (!next) {
          if (file !== INDEX && name && !own.has(name)) own.set(name, file);
          continue;
        }
        const nested = exportsOf(next);
        if (name) {
          if (!own.has(name)) {
            const target = entry.importName.kind === "Name" && entry.importName.name === name ? (nested.get(name) ?? next) : file;
            if (target !== INDEX) own.set(name, target);
          }
        } else if (entry.importName.kind === "AllButDefault") {
          for (const [k, target] of nested) if (!own.has(k)) own.set(k, target);
        }
      } else if (file !== INDEX && name && !own.has(name)) {
        own.set(name, file);
      }
    }
  }
  return own;
}

/** Which file has each of the index's names. */
const HAS = exportsOf(INDEX);
/** What an example brings of its own: a helper, a small game. Pictures aren't text, so they stay where the items are served. */
const isWidget = (file: string) => file.startsWith(OURS);
const isOwn = (file: string) => isWidget(file) || file.startsWith(join(REPO, "apps/kit/src/"));
/** An app's icon goes by its app. */
const pictureName = (file: string) => (file.endsWith("/public/icon.svg") ? `${basename(resolve(file, "../.."))}.svg` : relative(EXAMPLES, file).replaceAll("/", "-"));
/** A sibling CSS sheet imported by a kit component (`import "./button.css";`). */
const pieceCss = (spec: string) => (spec.startsWith("./") && spec.endsWith(".css") && !spec.slice(2).includes("/") ? spec.slice(2) : undefined);

/** The pieces with CSS of their own, which their components import in the repo. Here it all lands in one pieces.css. */
const PIECES = [...readFileSync(join(KIT, "all.css"), "utf8").matchAll(/@import "\.\/([\w-]+\.css)";/g)].map((m) => m[1]!).filter((name) => name !== "kit.css");

/** What the kit's lists lack: a component's sheet all.css doesn't have, a sheet there no component brings, an example no piece names. */
function unlisted(): string[] {
  const brought = new Set(
    readdirSync(KIT)
      .filter((f) => f.endsWith(".tsx"))
      .flatMap((f) => {
        const file = join(KIT, f);
        return parse(file, readFileSync(file, "utf8")).module.staticImports.flatMap((imp) => {
          const name = imp.entries.length === 0 ? pieceCss(imp.moduleRequest.value) : undefined;
          return name ? [name] : [];
        });
      }),
  );
  const shown = new Set([...COMPONENTS, ...MOTION, ...DATA].map(([file]) => file));
  return [
    ...[...brought].filter((name) => !PIECES.includes(name)).map((name) => `${name}: a component of the kit imports it, and packages/ui/src/kit/all.css doesn't.`),
    ...PIECES.filter((name) => !brought.has(name)).map((name) => `${name}: packages/ui/src/kit/all.css imports it, and no component of the kit does.`),
    ...readdirSync(EXAMPLES).filter((f) => f.endsWith(".tsx") && !shown.has(f.slice(0, -4))).map((f) => `${f}: apps/kit/shared/pieces.ts has no line for this example, so no page shows it.`),
  ];
}

/** A file's name in components/alto, an example's own in its examples folder, a widget's in its widgets folder. */
const landed = (file: string) => file.startsWith(EXAMPLES) ? relative(EXAMPLES, file) : basename(file);
const at = (file: string, from: "kit" | "examples") => `${from === "kit" ? "./" : "../"}${landed(file).replace(/\.tsx?$/, "")}`;

/**
 * A script file with "use client" where it needs it, so that a server page (Next.js) can import it: it calls a hook or
 * what else only a client has, or it hands a function on, which can't go from the server to a client component.
 */
const CLIENT = /\b(?:use[A-Z]\w*|createContext|flushSync)\s*[(<]|\bon[A-Z]\w*(?:=\{|: )|\{(?:\([^)]*\)|\w+) =>/;
const script = (content: string, code = content) => (CLIENT.test(code) ? `"use client";\n\n${content}` : content);

type Edit = { start: number; end: number; text: string };
const apply = (source: string, edits: Edit[]) => edits.toSorted((a, b) => b.start - a.start || b.end - a.end).reduce((code, e) => code.slice(0, e.start) + e.text + code.slice(e.end), source);
const nameOf = (node: ESTree.IdentifierName | ESTree.StringLiteral) => (node.type === "Identifier" ? node.name : node.value);

/** A file as it lands: every import from the kit's index split by the module that has what it names. */
function moved(file: string, from: "kit" | "examples") {
  const uses = new Set<string>();
  const own = new Set<string>();
  const pictures = new Set<string>();
  const packages = new Set<string>();
  /** What was an import and is a value here. */
  const pictureConsts: string[] = [];
  const rawConsts: string[] = [];
  const raw = readFileSync(file, "utf8");
  const edits: Edit[] = [];
  let lastImport: number | undefined;
  for (const stmt of parse(file, raw).program.body) {
    if (stmt.type !== "ImportDeclaration" && stmt.type !== "ExportAllDeclaration" && !(stmt.type === "ExportNamedDeclaration" && stmt.source)) continue;
    const source = stmt.source;
    if (!source) continue;
    const spec = source.value;
    const drop = () => edits.push({ start: stmt.start, end: raw[stmt.end] === "\n" ? stmt.end + 1 : stmt.end, text: "" });
    if (stmt.type === "ImportDeclaration") {
      if (stmt.specifiers.length === 0 && dirname(file) === KIT) {
        const name = pieceCss(spec);
        if (name) {
          if (!PIECES.includes(name)) throw new Error(`registry: ${relative(REPO, file)} imports ${name}, which packages/ui/src/kit/all.css doesn't.`);
          drop();
          continue;
        }
      }
      if (stmt.specifiers.length === 1 && stmt.specifiers[0]!.type === "ImportDefaultSpecifier" && spec.startsWith(".")) {
        if (/\.(?:jpg|svg)$/.test(spec)) {
          const picture = fileOf(file, spec)!;
          pictures.add(picture);
          pictureConsts.push(`const ${stmt.specifiers[0]!.local.name} = "${HOME}/pictures/${pictureName(picture)}";`);
          drop();
          continue;
        }
        if (spec.endsWith("?raw")) {
          rawConsts.push(`const ${stmt.specifiers[0]!.local.name} = ${JSON.stringify(readFileSync(fileOf(file, spec)!, "utf8"))};`);
          drop();
          continue;
        }
      }
      lastImport = stmt.end;
    }
    const to = fileOf(file, spec);
    const specifiers =
      stmt.type === "ExportNamedDeclaration"
        ? stmt.specifiers
        : stmt.type === "ImportDeclaration" && stmt.specifiers.every((s) => s.type === "ImportSpecifier")
          ? stmt.specifiers
          : [];
    if (to === INDEX && specifiers.length > 0) {
      const kind = stmt.type === "ImportDeclaration" ? "import" : "export";
      const type = (stmt.type === "ImportDeclaration" ? stmt.importKind : stmt.exportKind) === "type" ? "type " : "";
      const by = new Map<string, string[]>();
      for (const s of specifiers) {
        const text = raw.slice(s.start, s.end);
        const imported = nameOf(s.type === "ImportSpecifier" ? s.imported : s.local);
        const has = HAS.get(imported);
        if (!has) throw new Error(`registry: ${relative(REPO, file)} takes ${text} from the kit's index, which doesn't have it.`);
        by.set(has, [...(by.get(has) ?? []), text]);
      }
      edits.push({ start: stmt.start, end: stmt.end, text: [...by].map(([has, these]) => (uses.add(has), `${kind} ${type}{ ${these.join(", ")} } from "${at(has, from)}";`)).join("\n") });
    } else if (!to) {
      packages.add(spec.split("/").slice(0, spec.startsWith("@") ? 2 : 1).join("/"));
    } else if (isOwn(to)) {
      own.add(to);
      let rel = relative(dirname(landed(file)), landed(to));
      if (!rel.startsWith(".")) rel = `./${rel}`;
      if (!/\.tsx?$/.test(spec)) rel = rel.replace(/\.tsx?$/, "");
      if (rel !== spec) edits.push({ start: source.start, end: source.end, text: JSON.stringify(rel) });
    } else {
      uses.add(to);
      edits.push({ start: source.start, end: source.end, text: JSON.stringify(at(to, from)) });
    }
  }
  uses.delete(file);
  const consts = [...pictureConsts, ...rawConsts];
  const code = apply(raw, edits);
  const withConsts = consts.length ? apply(raw, [...edits, lastImport === undefined ? { start: 0, end: 0, text: `\n${consts.join("\n")}\n` } : { start: lastImport, end: lastImport, text: `\n\n${consts.join("\n")}` }]) : code;
  const content = file.endsWith(".tsx") ? `import "${from === "kit" ? "./" : "../"}kit.css";\n${withConsts}` : withConsts;
  return { source: script(content, code), uses, own, pictures, packages };
}

const pinned = (packages: Iterable<string>) => [...packages].filter((p) => p !== "react" && p !== "react-dom").sort().map((p) => (VERSIONS[p] && !/^(workspace|catalog|link|file):/.test(VERSIONS[p]!) ? `${p}@${VERSIONS[p]}` : p));
const url = (name: string) => `${HOME}/${name}.json`;
const schema = "https://ui.shadcn.com/schema/registry-item.json";

/** shimmer-text.css as plain CSS. It takes its shimmer from tw-shimmer, a Tailwind plugin, and a project may have no Tailwind. */
async function plain(css: string): Promise<string> {
  const made = await compile(css, {
    loadStylesheet: async (id) => {
      const path = join(UI, "node_modules", id, "src/index.css");
      return { path, base: dirname(path), content: readFileSync(path, "utf8") };
    },
  });
  return made.build([]);
}

/** The kit's styles, all of them: its modules share classes. Geist comes from its package, as an item holds only text. */
async function styles(): Promise<Item> {
  const seen = new Map<string, string>();
  const read = (file: string) => {
    const name = basename(file);
    if (seen.has(name)) return;
    seen.set(name, "");
    const css = [file, ...(name === "pieces.css" ? PIECES.map((piece) => join(KIT, piece)) : [])]
      .map((f) => readFileSync(f, "utf8"))
      .join("\n")
      .replace(/@font-face \{[\s\S]*?\n\}\n/g, "")
      .replace(/"Geist Mono"/g, '"Geist Mono Variable"')
      .replace(/"Geist"/g, '"Geist Variable"')
      .replace(/@import "(\.[^"]+)";/g, (_, spec: string) => (read(resolve(dirname(file), spec)), `@import "./${basename(spec)}";`));
    seen.set(name, name === "kit.css" ? css.replace('@import "@ui-sdk/core/layer.css";', (own) => [...FONTS.map((f) => `@import "${f}";`), own].join("\n")) : css);
  };
  read(join(KIT, "kit.css"));
  for (const [name, css] of seen) if (css.includes("@apply")) seen.set(name, await plain(css));
  return {
    $schema: schema, name: "kit-styles", type: "registry:style", title: "Styles", description: "The kit's tokens and classes, in light and dark.",
    dependencies: [...FONTS, ...pinned(["@ui-sdk/core"])], registryDependencies: [],
    files: [...seen].map(([name, content]) => ({ path: name, type: "registry:file", target: `${FOLDER}/${name}`, content })),
  };
}

/** Every item, and what a piece brings in all: itself, its modules and theirs. `left`: the pieces no item could be made of, and why. */
export async function registry(): Promise<{ left: string[]; items: Item[]; pictures: Map<string, string>; pieces: { name: string; title: string; description: string; packages: string[]; modules: string[] }[] }> {
  const modules = new Map<string, ReturnType<typeof moved>>();
  const add = (file: string) => {
    if (modules.has(file)) return;
    const m = moved(file, "kit");
    modules.set(file, m);
    m.uses.forEach(add);
  };
  // Projects can install kit-core by name even when no example needs the whole module.
  add(join(import.meta.dirname, "core.tsx"));
  /** An example's own files, and what those bring. */
  const withOwn = (e: ReturnType<typeof moved>) => {
    const all = new Set<string>();
    const next = [...e.own];
    while (next.length) {
      const f = next.pop()!;
      if (all.has(f)) continue;
      all.add(f);
      if (!/\.tsx?$/.test(f)) continue;
      const its = moved(f, "examples");
      next.push(...its.own);
      // A widget's parts are made of the kit too.
      if (isWidget(f)) for (const what of ["uses", "packages", "pictures"] as const) its[what].forEach((one) => e[what].add(one));
    }
    return [...all].sort((a, b) => (landed(a) < landed(b) ? -1 : landed(a) > landed(b) ? 1 : 0));
  };
  const ownSource = (f: string) => (!/\.tsx?$/.test(f) ? readFileSync(f, "utf8") : isWidget(f) ? moved(f, "examples").source : script(readFileSync(f, "utf8")));
  const examples = new Map<string, ReturnType<typeof moved>>();
  const left = unlisted();
  const widgets = new Set(WIDGETS.map(([name]) => name));
  const list = [...COMPONENTS, ...MOTION, ...DATA, ...WIDGETS].map(([name, title, description]) => ({ name, title, description })).filter(({ name }) => {
    const had = [...modules];
    try {
      const e = moved(join(widgets.has(name) ? OURS : EXAMPLES, `${name}.tsx`), "examples");
      withOwn(e);
      e.uses.forEach(add);
      examples.set(name, e);
      return true;
    } catch (e) {
      modules.clear();
      for (const [file, m] of had) modules.set(file, m);
      left.push(`${name}: ${e instanceof Error ? e.message : e}`);
      return false;
    }
  });

  const reach = (from: Iterable<string>) => {
    const all = new Set<string>();
    const next = [...from];
    while (next.length) {
      const f = next.pop()!;
      if (all.has(f)) continue;
      all.add(f);
      next.push(...modules.get(f)!.uses);
    }
    return all;
  };
  const reached = new Map([...modules.keys()].map((f) => [f, reach([f])]));
  /** Modules that need each other, by the first of them. */
  const group = new Map<string, string>();
  for (const f of modules.keys()) group.set(f, [...reached.get(f)!].filter((g) => reached.get(g)!.has(f)).sort((a, b) => a.localeCompare(b))[0]!);
  const itemOf = (file: string) => `kit-${landed(group.get(file)!).replace(/\.tsx?$/, "")}`;
  const needs = (uses: Iterable<string>, own = "") => [...new Set([...uses].map(itemOf))].filter((n) => n !== own).sort().map(url);

  const items: Item[] = [await styles()];
  for (const first of new Set(group.values())) {
    const own = [...modules.keys()].filter((f) => group.get(f) === first);
    const name = itemOf(first);
    items.push({
      $schema: schema, name, type: "registry:lib", title: landed(first), description: `Part of the kit: ${own.map(landed).join(", ")}.`,
      dependencies: pinned(new Set(own.flatMap((f) => [...modules.get(f)!.packages]))),
      registryDependencies: [url("kit-styles"), ...needs(own.flatMap((f) => [...modules.get(f)!.uses]), name)],
      files: own.map((f) => ({
        path: landed(f), type: "registry:file", target: `${FOLDER}/${landed(f)}`,
        content: modules.get(f)!.source,
      })),
    });
  }
  for (const p of list) {
    const e = examples.get(p.name)!;
    const folder = `${FOLDER}/${widgets.has(p.name) ? "widgets" : "examples"}`;
    items.push({
      $schema: schema, name: p.name, type: "registry:block", title: p.title, description: p.description,
      dependencies: pinned(e.packages), registryDependencies: [url("kit-styles"), ...needs(e.uses)],
      files: [
        { path: `${p.name}.tsx`, type: "registry:file", target: `${folder}/${p.name}.tsx`, content: e.source },
        ...withOwn(e).map((f) => ({ path: landed(f), type: "registry:file" as const, target: `${folder}/${landed(f)}`, content: ownSource(f) })),
      ],
    });
  }
  return {
    left,
    items,
    pictures: new Map([...examples.values()].flatMap((e) => [...e.pictures].map((f) => [pictureName(f), f] as const))),
    pieces: list.map(({ name, title, description }) => {
      const all = reach(examples.get(name)!.uses);
      return { name, title, description, modules: [...all].map(landed).sort(), packages: [...new Set([...examples.get(name)!.packages, ...[...all].flatMap((f) => [...modules.get(f)!.packages])])].filter((p) => !/^react(-dom)?$/.test(p)).sort() };
    }),
  };
}
