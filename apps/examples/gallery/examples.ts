// Every example and its files, from the examples/ folder at build time. An example is examples/<nn>-<slug>/, a Vite app
// of its own (README.md, "Layout"):
//   README.md     its title (the first "# " line) and what it shows
//   src/host.tsx  the page that embeds the app (a React component as default export, or host.ts exporting mount(el))
//   app/          the appOS app itself, packed into /apps/<slug>.wbn by its own build (scripts/build-apps.ts)
//   api/          optional: its backend's routes, served at /api/<route> (gallery/server.ts)
import type { ComponentType } from "react";
import { EXAMPLE_FOLDER } from "../scripts/examples.ts";

export interface HostModule {
  default?: ComponentType;
  /** A host without React: mounts into `el` and returns its cleanup. */
  mount?: (el: HTMLElement) => () => void;
}

export interface SourceFile {
  /** Relative to the example's folder: "src/host.tsx", "app/main.tsx". */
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

const hosts = import.meta.glob<HostModule>("../examples/*/src/host.{tsx,ts}");
const readmes = import.meta.glob<string>("../examples/*/README.md", { query: "?raw", import: "default", eager: true });
// What a fresh copy of the example holds: not what install and the builds write (its .gitignore lists them). The README
// is above, already loaded.
const sources = import.meta.glob<string>(
  [
    "../examples/*/**/*",
    "!../examples/*/README.md",
    "!**/node_modules/**",
    "!**/dist/**",
    "!**/public/apps/**",
    "!**/.next/**",
    "!**/next-env.d.ts",
  ],
  { query: "?raw", import: "default" },
);
// Dotfiles take `exhaustive`, which `vite build` needs to see them.
const dotfiles = import.meta.glob<string>("../examples/*/.gitignore", { query: "?raw", import: "default", exhaustive: true });

const PREFIX = "../examples/";

/** The order of the phone's file picker: the host page first, then its backend, then the app, then the rest. */
function rank(path: string): number {
  if (/^src\/host\.tsx?$/.test(path)) return 0;
  if (path.startsWith("src/")) return 1;
  if (path.startsWith("api/")) return 2;
  if (/^app\/main\.tsx?$/.test(path)) return 3;
  if (path.startsWith("app/")) return 4;
  return 5;
}

function build(): Example[] {
  const folders = new Set(Object.keys(hosts).map((k) => k.slice(PREFIX.length).split("/")[0]));
  return [...folders]
    .filter((f) => EXAMPLE_FOLDER.test(f))
    .sort()
    .map((folder) => {
      const readme = readmes[`${PREFIX}${folder}/README.md`];
      const [first, ...rest] = (readme ?? `# ${folder}`).split("\n");
      const own = Object.entries({ ...sources, ...dotfiles })
        .filter(([k]) => k.startsWith(`${PREFIX}${folder}/`))
        .map(([k, load]) => ({ path: k.slice(`${PREFIX}${folder}/`.length), load }))
        .concat(readme === undefined ? [] : [{ path: "README.md", load: async () => readme }])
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
