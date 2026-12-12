// The react dev template's own copy of React (workers/dashboard/src/lib/dev-apps.ts): `virtual:react-template` is React and
// react-dom/client as ES modules, built from this repo's node_modules (so the lockfile pins them), for the template
// to put in the app's files. The app's signed bundle then holds the React that runs, and needs no CDN
// (assistant-ui/appOS#6).
import { createRequire } from "node:module";
import { build, type Plugin, type Rollup } from "vite";

const ID = "virtual:react-template";
const ENTRY = "\0react-template-entry:";

/** { "react.js": source, "react-dom-client.js": source, …their shared chunk } as one module's default export. */
async function reactFiles(root: string): Promise<Record<string, string>> {
  const require = createRequire(root + "/");
  const names = Object.keys(require("react")).filter((n) => /^[A-Za-z_$][\w$]*$/.test(n));
  const entries: Record<string, string> = {
    react: `export { default } from "react";\nexport { ${names.join(", ")} } from "react";`,
    "react-dom-client": `export { createRoot, hydrateRoot, version } from "react-dom/client";`,
  };
  const out = (await build({
    configFile: false,
    root,
    logLevel: "warn",
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    plugins: [
      {
        name: "react-template-entries",
        resolveId: (id) => (id.startsWith(ENTRY) ? id : undefined),
        load: (id) => (id.startsWith(ENTRY) ? entries[id.slice(ENTRY.length)] : undefined),
      },
    ],
    build: {
      write: false,
      minify: true,
      rollupOptions: {
        input: Object.fromEntries(Object.keys(entries).map((n) => [n, ENTRY + n])),
        preserveEntrySignatures: "strict",
        output: { format: "es", entryFileNames: "[name].js", chunkFileNames: "[name]-shared.js" },
      },
    },
  })) as Rollup.RollupOutput | Rollup.RollupOutput[];
  const files: Record<string, string> = {};
  for (const o of [out].flat()) for (const c of o.output) if (c.type === "chunk") files[c.fileName] = c.code;
  return files;
}

export function reactTemplate(): Plugin {
  let root = process.cwd();
  return {
    name: "appos-react-template",
    configResolved: (config) => void (root = config.root),
    resolveId: (id) => (id === ID ? "\0" + ID : undefined),
    async load(id) {
      if (id !== "\0" + ID) return;
      return `export default ${JSON.stringify(await reactFiles(root))};`;
    },
  };
}
