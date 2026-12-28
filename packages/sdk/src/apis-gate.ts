// A build's check of its manifest's alto.apis, for the apps that list theirs by hand (apps/static-app.vite.ts, and the
// Board, which takes this module at a commit of Alto): Alto refuses a call to an API the manifest doesn't list
// ("not-declared"), so a build whose code calls one it doesn't list fails. alto() (vite.ts) adds it instead. No export
// of the package.
import type { Plugin } from "vite";
import { ApiUses, type Uncommented } from "./apis.ts";

/** By Vite's own parser, which says where each comment is: the rest stays as it was written. */
export const uncommented: Uncommented = async (code, file) => {
  const { parseSync } = await import("vite");
  const [path, query = ""] = file.split("?");
  const ext = /\.([cm]?[jt]sx?)$/.exec(path!)?.[1] ?? /\.([cm]?[jt]sx?)$/.exec(query)?.[1];
  if (!ext) return code;
  // Plain .js may hold JSX. In .ts it would be a type assertion.
  const lang = ext.endsWith("tsx") ? "tsx" : ext.includes("t") ? "ts" : "jsx";
  const { comments, errors } = parseSync(path!, code, { lang });
  if (errors.length) return code;
  let out = "";
  let at = 0;
  for (const { start, end } of comments) {
    out += `${code.slice(at, start)} `;
    at = end;
  }
  return out + code.slice(at);
};

/**
 * `listed` reads the manifest's alto.apis, `manifest` names the file to add to, and `done` gets what this build's code
 * calls, once it passed.
 */
export function apisGate(name: string, { root, manifest, listed, done }: { root: string; manifest: string; listed: () => readonly string[]; done?: (uses: ApiUses) => void }): Plugin {
  let uses = new ApiUses(root, uncommented);
  return {
    name: `${name}-apis`,
    apply: "build",
    buildStart() {
      uses = new ApiUses(root, uncommented);
    },
    transform: {
      order: "pre",
      async handler(code, id) {
        await uses.scan(code, id);
        return undefined;
      },
    },
    generateBundle() {
      const missing = uses.missing(listed());
      if (missing.length) this.error(`${manifest}: add ${missing.map((a) => `"${a}"`).join(", ")} to alto.apis (${uses.why(missing)}).`);
      done?.(uses);
    },
  };
}
