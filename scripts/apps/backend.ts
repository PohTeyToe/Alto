import { statSync } from "node:fs";
import { basename, join } from "node:path";

export function backendEntry(root: string): string {
  const paths = ["backend/src/index.ts", "backend/index.ts"];
  const entry = paths.map((path) => join(root, path)).find((path) => statSync(path, { throwIfNoEntry: false })?.isFile());
  if (!entry) throw new Error(`apps/${basename(root)}/manifest.json declares alto.actors. Add ${paths.join(" or ")}.`);
  return entry;
}

/** In a package backend, React hooks in a tap resource use tap's React shim. */
export const inBackendPackage = (importer: string) => /\/apps\/[^/]+\/backend\/src\//.test(importer);
