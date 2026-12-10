import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { coverage, declaredNames, differences, packageExports, usedNames } from "./coverage.ts";

const root = join(import.meta.dirname, "..");

test("an import of each kind uses its names; other packages don't count", () => {
  const text = `
    import { AppOSApp, type EmbedError, loadBundle as load } from "@assistant-ui/appos";
    import type { ErrorReport } from "@assistant-ui/appos/server";
    import adapter from "@assistant-ui/appos/next";
    import { useState } from "react";
    export { pack } from "@assistant-ui/appos/pack";
  `;
  assert.deepEqual(usedNames("x.tsx", text), {
    ".": ["AppOSApp", "EmbedError", "loadBundle"],
    "./server": ["ErrorReport"],
    "./next": ["default"],
    "./pack": ["pack"],
  });
});

test("naming an entry as a string, outside an import, uses its default export", () => {
  const text = `const config = { adapterPath: import.meta.resolve("@assistant-ui/appos/next") };`;
  assert.deepEqual(usedNames("next.config.ts", text), { "./next": ["default"] });
  assert.deepEqual(usedNames("x.ts", `const s = "@assistant-ui/appos-not-it";`), {});
});

test("a namespace import or export * fails: the names it uses can't be listed", () => {
  assert.throws(() => usedNames("x.ts", `import * as appos from "@assistant-ui/appos";`), /x\.ts: import \* from "@assistant-ui\/appos": import the names/);
  assert.throws(() => usedNames("x.ts", `export * from "@assistant-ui/appos/server";`), /x\.ts: export \* from "@assistant-ui\/appos\/server": name what/);
});

test("declaration files' names, export * followed", () => {
  const files: Record<string, string> = {
    "/p/index.d.ts": `export { A, type B as C } from "./a.ts"; export * from "./b.ts"; export declare const D = 1; export default E;`,
    "/p/b.d.ts": `export declare function F(): void; export interface G {} export default H;`,
  };
  assert.deepEqual([...declaredNames("/p/index.d.ts", (f) => files[f])].sort(), ["A", "C", "D", "F", "G", "default"]);
  assert.throws(() => declaredNames("/p/missing.d.ts", (f) => files[f]), /\/p\/missing\.d\.ts isn't there/);
});

test("the installed package lists its entries and names", () => {
  const { version, exports } = packageExports(join(root, "node_modules/@assistant-ui/appos"));
  assert.match(version, /^\d+\.\d+\.\d+/);
  assert.deepEqual(Object.keys(exports), [".", "./react", "./server", "./pack", "./next", "./vite"]);
  assert.ok(exports["."].includes("embedApp"));
  assert.ok(exports["./react"].includes("AppOSApp"));
  assert.ok(exports["./next"].includes("default"));
  assert.ok(exports["./vite"].includes("appos"));
});

const exports = { ".": ["AppOSApp", "embedApp"], "./pack": ["pack"] };

test("coverage counts used names per entry and lists the rest", () => {
  const report = coverage(exports, [{ path: "a.tsx", text: `import { AppOSApp } from "@assistant-ui/appos";` }]);
  assert.deepEqual(report.covered, { ".": ["AppOSApp"], "./pack": [] });
  assert.deepEqual(report.missing, { ".": ["embedApp"], "./pack": ["pack"] });
  assert.deepEqual(report.count, { covered: 1, total: 3 });
  assert.deepEqual(report.unknown, []);
});

test("a name the package doesn't export is reported with its file", () => {
  const report = coverage(exports, [{ path: "a.ts", text: `import { Gone } from "@assistant-ui/appos";` }]);
  assert.deepEqual(report.unknown, [". Gone (a.ts)"]);
});

test("a planted drop fails against the baseline, and so does a stale baseline", () => {
  const baseline = { ".": ["AppOSApp", "embedApp"] };
  const dropped = coverage(exports, [{ path: "a.tsx", text: `import { AppOSApp } from "@assistant-ui/appos";` }]);
  assert.deepEqual(differences(dropped, baseline), [". embedApp: no example uses it any more"]);
  const grown = coverage(exports, [
    { path: "a.tsx", text: `import { AppOSApp, embedApp } from "@assistant-ui/appos"; import { pack } from "@assistant-ui/appos/pack";` },
  ]);
  assert.deepEqual(differences(grown, baseline), ["./pack pack: covered now, but coverage.json doesn't list it"]);
  assert.deepEqual(differences(grown, { ".": ["AppOSApp", "embedApp"], "./pack": ["pack"] }), []);
});
