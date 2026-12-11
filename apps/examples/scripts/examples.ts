// The examples are the folders examples/<nn>-<slug>: <nn> orders them in the gallery, <slug> names them in URLs and
// their bundle (/apps/<slug>.wbn). Each holds its app in app/ and, when it shows a host page of its own, that page in
// host/: two packages, neither importing the other (README.md, "Layout"). The gallery (gallery/examples.ts) reads the
// same names through import.meta.glob.

export interface ExampleFolder {
  folder: string;
  slug: string;
}

export const EXAMPLE_FOLDER = /^(\d\d)-([a-z0-9-]+)$/;

export function exampleFolders(names: string[]): ExampleFolder[] {
  return names
    .filter((n) => EXAMPLE_FOLDER.test(n))
    .sort()
    .map((folder) => ({ folder, slug: folder.replace(EXAMPLE_FOLDER, "$2") }));
}

/**
 * Which route file answers each /api/<route>: "<nn>-<slug>/host/api/<route>.ts", relative to examples/, as an example's
 * host/vite.config.ts serves it. The gallery serves every example on one origin, so two examples can't share a route name.
 * `files` are the examples' route files, relative to examples/.
 */
export function apiRoutes(files: string[]): Map<string, string> {
  const routes = new Map<string, string>();
  for (const file of files) {
    const m = /^(\d\d-[a-z0-9-]+)\/host\/api\/([a-z0-9-]+)\.ts$/.exec(file);
    if (!m) continue;
    const other = routes.get(m[2]);
    if (other) throw new Error(`/api/${m[2]} is both examples/${other} and examples/${file}: rename one, since the gallery serves them on one origin`);
    routes.set(m[2], file);
  }
  return routes;
}

/** The route name in an /api/<route> path, or undefined. */
export function apiRouteName(pathname: string): string | undefined {
  return /^\/api\/([a-z0-9-]+)$/.exec(pathname)?.[1];
}
