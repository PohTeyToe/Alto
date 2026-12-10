import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { test } from "node:test";
import { apiRouteName, apiRoutes } from "./examples.ts";

const examples = resolve(import.meta.dirname, "../examples");

test("each /api/<route> is one example's api/<route>.ts", () => {
  const routes = apiRoutes(["04-ai-gateway/api/ai.ts", "08-error-reports/api/reports.ts", "08-error-reports/app/main.tsx"]);
  assert.deepEqual([...routes], [
    ["ai", "04-ai-gateway/api/ai.ts"],
    ["reports", "08-error-reports/api/reports.ts"],
  ]);
  assert.equal(apiRouteName("/api/ai"), "ai");
  assert.equal(apiRouteName("/api/ai/more"), undefined);
  assert.equal(apiRouteName("/apps/ai.wbn"), undefined);
});

test("two examples with one route name fail, since the gallery serves them on one origin", () => {
  assert.throws(
    () => apiRoutes(["04-ai-gateway/api/ai.ts", "13-other/api/ai.ts"]),
    { message: "/api/ai is both examples/04-ai-gateway/api/ai.ts and examples/13-other/api/ai.ts: rename one, since the gallery serves them on one origin" },
  );
});

// An example whose README says its app is another's, unchanged, holds a copy of it, so it runs on its own. Only the
// bundle's name in vite.config.ts differs.
const COPIES: Record<string, string> = {
  "05-permissions": "03-ai",
  "06-spend-limit": "03-ai",
  "07-ai-errors": "03-ai",
  "11-frame": "10-inspect",
};

function files(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && !/(^|\/)(dist|node_modules)(\/|$)/.test(relative(dir, e.parentPath)))
    .map((e) => relative(dir, join(e.parentPath, e.name)))
    .sort();
}

test("a copied app is its original, unchanged", () => {
  for (const [copy, original] of Object.entries(COPIES)) {
    const [a, b] = [join(examples, copy, "app"), join(examples, original, "app")];
    assert.deepEqual(files(a), files(b), `${copy}/app has other files than ${original}/app`);
    for (const f of files(a)) {
      const slug = (folder: string) => folder.slice(3);
      const text = readFileSync(join(a, f), "utf8").replaceAll(`/${slug(copy)}.wbn`, `/${slug(original)}.wbn`);
      assert.equal(text, readFileSync(join(b, f), "utf8"), `${copy}/app/${f} differs from ${original}/app/${f}`);
    }
  }
});

test("the stand-in model is the same in every example that has one", () => {
  const copies = readdirSync(examples).filter((e) => files(join(examples, e)).includes("src/echo-model.ts"));
  assert.deepEqual(copies, ["03-ai", "05-permissions", "06-spend-limit", "07-ai-errors"]);
  const [first, ...rest] = copies.map((e) => readFileSync(join(examples, e, "src/echo-model.ts"), "utf8"));
  for (const [i, text] of rest.entries()) assert.equal(text, first, `${copies[i + 1]}/src/echo-model.ts differs from ${copies[0]}'s`);
});
