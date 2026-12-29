// What a build is made from, for who asks (ALTO_BUILD_READS=<file>; the deploy's build asks, scripts/deploy.mjs, and
// pnpm land reads its answer to know whether a landing changes the shell): every module of the build, and every file and folder its plugins read themselves (the docs, the
// catalog, public/), one path a line, a folder as "<path>/". Nothing is written, and nothing is patched, without it.
import { appendFileSync } from "node:fs";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { isAbsolute } from "node:path";
import type { Plugin } from "vite";

const OUT = process.env.ALTO_BUILD_READS;
const say = (path: unknown, folder = false) => {
  if (typeof path === "string" && isAbsolute(path)) appendFileSync(OUT!, `${path}${folder ? "/" : ""}\n`);
};
if (OUT && !(fs as { altoReads?: true }).altoReads) {
  (fs as { altoReads?: true }).altoReads = true;
  const wrap = <T extends object>(on: T, name: keyof T & string, folder = false) => {
    const was = on[name] as unknown as (...args: unknown[]) => unknown;
    (on as Record<string, unknown>)[name] = function (this: unknown, ...args: unknown[]) {
      say(args[0] instanceof URL ? args[0].pathname : args[0], folder);
      return was.apply(this, args);
    };
  };
  for (const name of ["readFileSync", "readFile", "createReadStream", "copyFileSync", "cpSync"] as const) wrap(fs, name);
  for (const name of ["readdirSync", "readdir"] as const) wrap(fs, name, true);
  wrap(fs.promises, "readFile");
  wrap(fs.promises, "readdir", true);
  syncBuiltinESMExports();
}

/** A file the build runs or reads in a way nothing here sees (a script it starts in a process of its own). */
export const read = (path: string) => void (OUT && say(path));

/** Says the build's modules, its config's files and its public folder. In each build of the shell, the one inside it too (first-home.ts). */
export function reads(): Plugin {
  return {
    name: "alto-reads",
    apply: "build",
    configResolved(config) {
      if (!OUT) return;
      for (const file of config.configFileDependencies) say(file);
      if (config.configFile) say(config.configFile);
      if (config.publicDir) say(config.publicDir, true);
    },
    buildEnd() {
      if (OUT) for (const id of this.getModuleIds()) say(id.replace(/[?#].*$/, ""));
    },
  };
}
