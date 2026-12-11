import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { test } from "node:test";
import { apiRouteName, apiRoutes } from "./examples.ts";

const examples = resolve(import.meta.dirname, "../examples");

test("each /api/<route> is one example's api/<route>.ts", () => {
  const routes = apiRoutes(["04-ai-gateway/host/api/ai.ts", "08-error-reports/host/api/reports.ts", "08-error-reports/app/main.tsx"]);
  assert.deepEqual([...routes], [
    ["ai", "04-ai-gateway/host/api/ai.ts"],
    ["reports", "08-error-reports/host/api/reports.ts"],
  ]);
  assert.equal(apiRouteName("/api/ai"), "ai");
  assert.equal(apiRouteName("/api/ai/more"), undefined);
  assert.equal(apiRouteName("/apps/ai.wbn"), undefined);
});

test("two examples with one route name fail, since the gallery serves them on one origin", () => {
  assert.throws(
    () => apiRoutes(["04-ai-gateway/host/api/ai.ts", "13-other/host/api/ai.ts"]),
    { message: "/api/ai is both examples/04-ai-gateway/host/api/ai.ts and examples/13-other/host/api/ai.ts: rename one, since the gallery serves them on one origin" },
  );
});

// An example whose README says its app is another's, unchanged, holds a copy of it, so it runs on its own. Only the
// package's name differs.
const COPIES: Record<string, string> = {
  "05-permissions": "03-ai",
  "06-spend-limit": "03-ai",
  "07-ai-errors": "03-ai",
  "11-frame": "10-inspect",
};

function files(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && !/(^|\/)(dist|node_modules)(\/|$)/.test(relative(dir, e.parentPath)) && !e.name.endsWith(".wbn"))
    .map((e) => relative(dir, join(e.parentPath, e.name)))
    .sort();
}

test("a copied app is its original, unchanged", () => {
  for (const [copy, original] of Object.entries(COPIES)) {
    const [a, b] = [join(examples, copy, "app"), join(examples, original, "app")];
    assert.deepEqual(files(a), files(b), `${copy}/app has other files than ${original}/app`);
    for (const f of files(a)) {
      const name = (folder: string) => `appos-example-${folder.slice(3)}-app`;
      const text = readFileSync(join(a, f), "utf8").replaceAll(name(copy), name(original));
      assert.equal(text, readFileSync(join(b, f), "utf8"), `${copy}/app/${f} differs from ${original}/app/${f}`);
    }
  }
});

test("the stand-in model is the same in every example that has one", () => {
  const copies = readdirSync(examples).filter((e) => files(join(examples, e)).includes("host/src/echo-model.ts"));
  assert.deepEqual(copies, ["03-ai", "05-permissions", "06-spend-limit", "07-ai-errors"]);
  const [first, ...rest] = copies.map((e) => readFileSync(join(examples, e, "host/src/echo-model.ts"), "utf8"));
  for (const [i, text] of rest.entries()) assert.equal(text, first, `${copies[i + 1]}/host/src/echo-model.ts differs from ${copies[0]}'s`);
});

// An example is its app alone (app/) or a host page and an app (host/ and app/): two packages, neither importing the
// other, so either runs or ships without the other's code.
test("each example is app/, or host/ and app/, each a package importing only its own files", () => {
  for (const example of readdirSync(examples).filter((e) => /^\d\d-/.test(e))) {
    const own = readdirSync(join(examples, example)).filter((n) => n !== "node_modules" && n !== ".DS_Store").sort();
    assert.ok(["README.md,app", "README.md,app,host"].includes(own.join()), `examples/${example} holds ${own.join(", ")}`);
    for (const codebase of own.filter((n) => n !== "README.md")) {
      const dir = join(examples, example, codebase);
      assert.ok(files(dir).includes("package.json"), `examples/${example}/${codebase} has no package.json`);
      for (const f of files(dir).filter((f) => /\.(ts|tsx|mts)$/.test(f))) {
        for (const [, spec] of readFileSync(join(dir, f), "utf8").matchAll(/(?:from|import)\s*\(?\s*"(\.[^"]*)"/g)) {
          const target = relative(dir, resolve(dir, f, "..", spec));
          assert.ok(!target.startsWith(".."), `examples/${example}/${codebase}/${f} imports ${spec}, outside its package`);
        }
      }
    }
  }
});
