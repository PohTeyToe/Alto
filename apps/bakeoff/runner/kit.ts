// appOS's kit for a convert run's agent, mounted read-only at /appos (kit/README.md says what is in it): appOS's docs,
// fetched from the examples site when the kit is made, its SDK's guide and sources, two example apps, and its CLI with the packer it uses, from this runner's own build of the repo.
// Files only: the agent gets no access to appOS's repositories.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

/** The kit's sources, keyed by their paths in the repository ("./packages/appos-client/GUIDE.md"). */
const KIT_FILES = import.meta.glob(
  [
    "./packages/appos-client/GUIDE.md",
    "./packages/appos-client/package.json",
    "./packages/appos-client/src/**/*",
    // The SDK only: the build tools (appos(), the Next.js adapter, pack()) import appOS's workers/dashboard/src/lib by a path out of the
    // package, which breaks once an agent copies them into its repository. The kit's CLI packs and signs instead.
    "!./packages/appos-client/src/{vite,pack,default-manifest}.ts",
    "!./packages/appos-client/src/next/**",
    "./packages/appos-statewire/package.json",
    "./packages/appos-statewire/src/**/*",
    "./apps/baseline/**/*",
    "./apps/draw/**/*",
    "!**/node_modules/**",
    "!**/dist/**",
    "./apps/static-app.vite.ts",
    "./scripts/appos.mjs",
    "./workers/dashboard/src/lib/pack.ts",
    // The signing code scripts/appos.mjs and pack.ts import from source.
    "./workers/dashboard/src/lib/swbn/*.ts",
    "./apps/bakeoff/runner/kit/README.md",
  ],
  { base: "../../../", query: "?raw", import: "default", eager: true },
) as Record<string, string>;
/** Each kit file at its path in the kit. */
export function kitFiles(): Record<string, string> {
  const moves: [RegExp, string][] = [
    [/^\.\/apps\/bakeoff\/runner\/kit\//, ""],
    [/^\.\/apps\/baseline\//, "examples/baseline/"],
    [/^\.\/apps\/draw\//, "examples/draw/"],
    [/^\.\//, ""],
  ];
  return Object.fromEntries(
    Object.entries(KIT_FILES).map(([path, text]) => {
      const [re, to] = moves.find(([re]) => re.test(path))!;
      const at = path.replace(re, to);
      // The SDK's packages name each other as workspace packages; in the kit, as the folders beside them.
      return [at, at === "packages/appos-statewire/package.json" ? text.replace('"@assistant-ui/appos": "workspace:*"', '"@assistant-ui/appos": "file:../appos-client"') : text];
    }),
  );
}
/**
 * appOS's docs for app authors, as the examples site serves them (assistant-ui/appos-examples, gallery/docs/): the
 * spec, the essays and the guides, at their paths under docs/ in the kit. Fetched each time a kit is made, so the kit
 * has what the site has now; a run fails rather than start without them.
 */
const DOCS_SITE = process.env.BAKEOFF_DOCS_SITE || "https://appos-examples.assistant-ui.workers.dev";

async function docsFiles(): Promise<Record<string, string>> {
  const get = async (path: string) => {
    const res = await fetch(`${DOCS_SITE}/docs/${path}`, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(`appOS's docs: ${DOCS_SITE}/docs/${path} answered ${res.status}`);
    return res.text();
  };
  const { files } = JSON.parse(await get("index.json")) as { files: string[] };
  if (!files.some((f) => f.endsWith(".md"))) throw new Error(`appOS's docs: ${DOCS_SITE}/docs/index.json lists no pages`);
  return Object.fromEntries(await Promise.all(files.map(async (f) => [`docs/${f}`, await get(f)] as const)));
}

/** The kit's folder on this machine, written the first time this version of it is needed. */
export async function ensureKit(): Promise<string> {
  const files = { ...kitFiles(), ...(await docsFiles()) };
  const hash = createHash("sha256").update(JSON.stringify(files)).digest("hex").slice(0, 12);
  const kit = join(process.env.BAKEOFF_HOME || join(homedir(), ".bakeoff"), `kit-${hash}`);
  if (existsSync(kit)) return kit;
  const making = `${kit}.${process.pid}`;
  rmSync(making, { recursive: true, force: true });
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(making, path)), { recursive: true });
    writeFileSync(join(making, path), text);
  }
  // The packer the image installs (Dockerfile), where appOS's CLI looks for it.
  symlinkSync("/usr/local/lib/node_modules", join(making, "node_modules"));
  renameSync(making, kit);
  return kit;
}
