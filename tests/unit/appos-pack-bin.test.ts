// The appos-pack bin of @assistant-ui/appos (packages/appos-client/src/pack-cli.ts), run as a site runs it: from its
// source here, which Node runs with type stripping, as dist/appos-pack.js runs once built.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const bin = join(import.meta.dirname, "../../packages/appos-client/src/pack-cli.ts");

describe("appos-pack", () => {
  let dir: string;
  const run = (...args: string[]) => spawnSync(process.execPath, [bin, ...args], { cwd: dir, encoding: "utf8" });
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "appos-pack-bin-"));
    mkdirSync(join(dir, "site"));
    writeFileSync(join(dir, "site/index.html"), '<!doctype html><link rel="manifest" href="/manifest.webmanifest"><title>Hi</title>');
    writeFileSync(join(dir, "site/manifest.webmanifest"), '{ "name": "Hi", "start_url": "/" }');
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("packs a folder into dist/app.wbn by default and says what it packed, as appos() does", async () => {
    const r = run("site");
    expect(r.stderr).toBe("");
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/^appos: packed site into dist\/app\.wbn \(2 files, \d+ KB\)\n$/);
    const { Bundle } = await import("wbn");
    expect(new Bundle(readFileSync(join(dir, "dist/app.wbn"))).urls).toEqual(expect.arrayContaining(["/index.html", "/manifest.webmanifest"]));
  });

  it("writes where --out names, with [hash]", () => {
    const r = run("site", "--out", "public/app.[hash].wbn");
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/^appos: packed site into public\/app\.[0-9a-f]{12}\.wbn /);
  });

  it("prints its help, and refuses no folder, an unknown option or an --out inside the folder", () => {
    expect(run("--help").stdout).toMatch(/^Usage: appos-pack <dir> \[--out <file>\]/);
    for (const args of [[], ["site", "--bogus"], ["site", "--out", "site/app.wbn"]]) {
      const r = run(...args);
      expect(r.status).toBe(2);
      expect(r.stderr).toMatch(/^appos-pack: /);
    }
  });

  it("fails with the reason when the folder isn't there", () => {
    const r = run("nothing");
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/^appos-pack: .*nothing/);
  });
});
