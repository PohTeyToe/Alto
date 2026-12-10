// Every example and its files, from the examples/ folder at build time. An example is examples/<nn>-<slug>/ with:
//   README.md   its title (the first "# " line) and what it shows
//   host.tsx    the page that embeds it (a React component as default export, or host.ts exporting mount(el))
//   app/        the appOS app itself, packed into /apps/<slug>.wbn by its own build (scripts/build-apps.ts)
//   api/        optional: its backend's routes, served at /api/<slug>/<route> (gallery/server.ts)
import type { ComponentType } from "react";
import { EXAMPLE_FOLDER } from "../scripts/examples.ts";

export interface HostModule {
  default?: ComponentType;
  /** A host without React: mounts into `el` and returns its cleanup. */
  mount?: (el: HTMLElement) => () => void;
}

export interface SourceFile {
  /** Relative to the example's folder: "host.tsx", "app/main.tsx". */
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
// READMEs are above, whole; dist/ and next-env.d.ts are what the apps' builds write, not source.
const sources = import.meta.glob<string>(["../examples/**/*", "!**/README.md", "!**/next-env.d.ts", "!**/dist/**"], {
  query: "?raw",
  import: "default",
});

const PREFIX = "../examples/";

/** Host first, then its backend, then the app (entry first, manifest last), then the rest. */
function rank(path: string): number {
  if (/^host\.tsx?$/.test(path)) return 0;
  if (path.startsWith("api/")) return 1;
  if (/^app\/main\.tsx?$/.test(path)) return 2;
  if (path.startsWith("app/public/")) return 5;
  if (path === "app/index.html") return 4;
  if (path.startsWith("app/")) return 3;
  return 6;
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

/**
 * Where a README link goes in the gallery: a file of the example opens in its Source tab ("app/main.tsx"), a file of
 * another example opens in that one's ("../03-ai/app/main.tsx"). Anything else (a URL, "#…") is left as written.
 */
export function linkHref(example: Example, href: string): string {
  if (/^([a-z]+:|#)/.test(href)) return href;
  const path = new URL(href, `https://x/${example.folder}/`).pathname.slice(1);
  const [folder, ...rest] = path.split("/");
  const target = examples.find((e) => e.folder === folder);
  return target ? `#/${target.slug}/${rest.join("/")}` : href;
}
