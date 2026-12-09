// The examples are the folders examples/<nn>-<slug>: <nn> orders them in the gallery, <slug> names them in URLs and
// their bundle (/apps/<slug>.wbn). The gallery (gallery/examples.ts) reads the same names through import.meta.glob.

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
 * The route file that answers a request path: /api/<slug>/<route> is examples/<nn>-<slug>/api/<route>.ts, relative to
 * examples/. `folders` are the names in examples/.
 */
export function apiRouteFile(pathname: string, folders: string[]): string | undefined {
  const m = /^\/api\/([a-z0-9-]+)\/([a-z0-9-]+)$/.exec(pathname);
  const example = m && exampleFolders(folders).find((e) => e.slug === m[1]);
  return example ? `${example.folder}/api/${m[2]}.ts` : undefined;
}
