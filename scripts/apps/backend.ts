import { existsSync } from "node:fs";
import { join } from "node:path";

export function backendEntry(root: string): string | undefined {
  return ["backend/src/index.ts", "backend/index.ts"].map((p) => join(root, p)).find((p) => existsSync(p));
}

/** In a package backend, React hooks in a tap resource use tap's React shim. */
export const inBackendPackage = (importer: string) => /\/apps\/[^/]+\/backend\/src\//.test(importer);
