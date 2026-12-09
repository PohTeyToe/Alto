// Every example and its files, from the examples/ folder at build time. An example is examples/<nn>-<slug>/ with:
//   README.md   its title (the first "# " line) and what it shows
//   host.tsx    the page that embeds it (a React component as default export, or host.ts exporting mount(el))
//   app/        the appOS app itself, packed into /apps/<slug>.wbn (scripts/build-apps.ts)
//   api/        optional: its backend's routes, served at /api/<slug>/<route> (gallery/server.ts)
import type { ComponentType } from "react";
import { EXAMPLE_FOLDER } from "../scripts/examples.ts";

export interface HostModule {
  default?: ComponentType;
  /** A host without React: mounts into `el` and returns its cleanup. */
  mount?: (el: HTMLElement) => () => void;
}

export interface SourceFile {
  /** Relative to the example's folder: "host.tsx", "app/main.tsx", "../app.css". */
  path: string;
  load: () => Promise<string>;
}

export interface Example {
  slug: string;
  folder: string;
  title: string;
  /** README.md after its title. */
  body: string;
  host: () => Promise<HostModule>;
  files: SourceFile[];
}

const hosts = import.meta.glob<HostModule>("../examples/*/host.{tsx,ts}");
const readmes = import.meta.glob<string>("../examples/*/README.md", { query: "?raw", import: "default", eager: true });
// READMEs are above, whole; next-env.d.ts is what `next build` writes, not source.
const sources = import.meta.glob<string>(["../examples/**/*", "!**/README.md", "!**/next-env.d.ts"], { query: "?raw", import: "default" });

const PREFIX = "../examples/";

/** Host first, then its backend, then the app (entry first, manifest last), then shared files it references. */
function rank(path: string): number {
  if (/^host\.tsx?$/.test(path)) return 0;
  if (path.startsWith("api/")) return 1;
  if (/^app\/main\.tsx?$/.test(path)) return 2;
  if (path.startsWith("app/public/")) return 5;
  if (path === "app/index.html") return 4;
  if (path.startsWith("app/")) return 3;
  return 6;
}

/**
 * Files outside the example's folder that its sources or README name by a relative path ("../../app.css"), as keys
 * under examples/ ("app.css").
 */
function sharedRefs(folder: string, texts: string[]): string[] {
  const found = new Set<string>();
  for (const text of texts) {
    for (const m of text.matchAll(/["'(](\.\.\/[^"')\s]+)["')]/g)) found.add(m[1]);
  }
  const shared: string[] = [];
  for (const ref of found) {
    // Resolve against both the folder and app/: "../pack.ts" from README.md, "../../app.css" from app/main.tsx.
    for (const base of [`${folder}/`, `${folder}/app/`]) {
      const key = new URL(ref, `https://x/${base}`).pathname.slice(1);
      if (!key.startsWith(`${folder}/`) && `${PREFIX}${key}` in sources) shared.push(key);
    }
  }
  return [...new Set(shared)].sort();
}

async function eagerTexts(keys: string[]): Promise<string[]> {
  return Promise.all(keys.filter((k) => /\.(tsx?|md|html|css)$/.test(k)).map((k) => sources[k]()));
}

function build(): Example[] {
  const folders = new Set(Object.keys(hosts).map((k) => k.slice(PREFIX.length).split("/")[0]));
  return [...folders]
    .filter((f) => EXAMPLE_FOLDER.test(f))
    .sort()
    .map((folder) => {
      const readme = readmes[`${PREFIX}${folder}/README.md`] ?? `# ${folder}`;
      const [first, ...rest] = readme.split("\n");
      const own = Object.keys(sources)
        .filter((k) => k.startsWith(`${PREFIX}${folder}/`))
        .map((k) => ({ path: k.slice(`${PREFIX}${folder}/`.length), load: sources[k] }))
        .sort((a, b) => rank(a.path) - rank(b.path) || a.path.localeCompare(b.path));
      const hostKey = Object.keys(hosts).find((k) => k.startsWith(`${PREFIX}${folder}/`))!;
      return {
        slug: folder.replace(EXAMPLE_FOLDER, "$2"),
        folder,
        title: first.replace(/^#\s*/, ""),
        body: rest.join("\n").trim(),
        host: hosts[hostKey],
        files: own,
      };
    });
}

export const examples = build();

/** The example's files with the shared ones it references appended, e.g. "../app.css". */
export async function filesOf(example: Example): Promise<SourceFile[]> {
  const keys = example.files.map((f) => `${PREFIX}${example.folder}/${f.path}`);
  const texts = [...(await eagerTexts(keys)), example.body];
  const shared = sharedRefs(example.folder, texts).map((key) => ({ path: `../${key}`, load: sources[`${PREFIX}${key}`] }));
  return [...example.files, ...shared];
}
