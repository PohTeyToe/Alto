// Every example and its files, from the examples/ folder at build time. An example is examples/<nn>-<slug>/ (README.md,
// "Layout"):
//   README.md  its title (the first "# " line) and what it shows
//   app/       the appOS app, a package of its own, packed into /apps/<slug>.wbn by its own build (scripts/build-apps.ts)
//   host/      optional: the page that embeds the app, a package of its own: src/host.tsx (a React component as default
//              export, or host.ts exporting mount(el)), and api/, its backend's routes at /api/<route> (gallery/server.ts)
// An example with host/ is a host and an app; without it, an app alone, which the gallery embeds with <AppOSApp src>.
import type { ComponentType } from "react";
import { EXAMPLE_FOLDER } from "../scripts/examples.ts";
import { ESSENTIALS, type Essential } from "./essentials.ts";

export interface HostModule {
  default?: ComponentType;
  /** A host without React: mounts into `el` and returns its cleanup. */
  mount?: (el: HTMLElement) => () => void;
}

export interface SourceFile {
  /** Relative to the example's folder: "host/src/host.tsx", "app/main.tsx". */
  path: string;
  load: () => Promise<string>;
  /** The lines this example is about, highlighted (gallery/essentials.ts). */
  essentials?: readonly Essential[];
}

/** One package of an example: its app, or its host page. */
export interface Codebase {
  /** Its folder in the example, the first part of each of its files' paths. */
  dir: "host" | "app";
  label: "Host" | "App";
  files: SourceFile[];
  /** The file its tab opens on: the first with essential lines, else the first. */
  main: SourceFile;
}

export interface Example {
  slug: string;
  folder: string;
  title: string;
  /** README.md after its title. */
  body: string;
  /** The example's own host page; an app alone has none, and the gallery embeds it itself. */
  host?: () => Promise<HostModule>;
  /** The host's, if it has one, then the app's. */
  codebases: Codebase[];
}

const hosts = import.meta.glob<HostModule>("../examples/*/host/src/host.{tsx,ts}");
const readmes = import.meta.glob<string>("../examples/*/README.md", { query: "?raw", import: "default", eager: true });
// What a fresh copy of each codebase holds: not what install and the builds write (its .gitignore lists them).
const sources = import.meta.glob<string>(
  [
    "../examples/*/{app,host}/**/*",
    "!**/node_modules/**",
    "!**/dist/**",
    "!**/public/apps/**",
    "!**/*.wbn",
    "!**/.next/**",
    "!**/next-env.d.ts",
  ],
  { query: "?raw", import: "default" },
);
// Dotfiles take `exhaustive`, which `vite build` needs to see them.
const dotfiles = import.meta.glob<string>("../examples/*/{app,host}/.gitignore", { query: "?raw", import: "default", exhaustive: true });

const PREFIX = "../examples/";

/** The order of the phone's file picker: the code that embeds or is the app first, then the rest. */
function rank(path: string): number {
  if (/^host\/src\/host\.tsx?$/.test(path) || /^app\/(main\.tsx?|src\/app\/page\.tsx)$/.test(path)) return 0;
  if (path.startsWith("host/src/") || path.startsWith("app/src/")) return 1;
  if (path.startsWith("host/api/")) return 2;
  return 3;
}

function build(): Example[] {
  const folders = Object.keys(readmes).map((k) => k.slice(PREFIX.length).split("/")[0]);
  const all = Object.entries({ ...sources, ...dotfiles });
  return folders
    .filter((f) => EXAMPLE_FOLDER.test(f))
    .sort()
    .map((folder) => {
      const [first, ...rest] = readmes[`${PREFIX}${folder}/README.md`].split("\n");
      const codebase = (dir: Codebase["dir"], label: Codebase["label"]): Codebase => {
        const files = all
          .filter(([k]) => k.startsWith(`${PREFIX}${folder}/${dir}/`))
          .map(([k, load]) => {
            const path = k.slice(`${PREFIX}${folder}/`.length);
            return { path, load, essentials: ESSENTIALS[folder]?.[path] };
          })
          .sort((a, b) => rank(a.path) - rank(b.path) || a.path.localeCompare(b.path));
        return { dir, label, files, main: files.find((f) => f.essentials) ?? files[0] };
      };
      const hostKey = Object.keys(hosts).find((k) => k.startsWith(`${PREFIX}${folder}/`));
      return {
        slug: folder.replace(EXAMPLE_FOLDER, "$2"),
        folder,
        title: first.replace(/^#\s*/, ""),
        body: rest.join("\n").trim(),
        host: hostKey ? hosts[hostKey] : undefined,
        codebases: hostKey ? [codebase("host", "Host"), codebase("app", "App")] : [codebase("app", "App")],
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
