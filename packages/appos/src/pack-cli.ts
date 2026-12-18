#!/usr/bin/env node
// appos-pack: the command-line pack(), for an app built without Vite or Next.js
// (a hand-written page, another bundler's output). `appos-pack <dir> [--out <file>]`.
// Imports carry .ts so Node can run this file with type stripping.
import { relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { pack } from "./pack.ts";

const HELP = `Usage: appos-pack <dir> [--out <file>]

Packs an app's folder into an unsigned appOS bundle (.wbn): every file in it,
served at its path, with <dir>/index.html as the app's page.

  <dir>         The folder to pack: a build's output (dist), or a site's own
                folder as it is ("."). Dot files and folders, files that hold
                secrets (.env, *.pem, *.key, credentials.json...), the bundle
                --out names, and node_modules at the top always stay out. A
                folder with a package.json (a project) also leaves out
                package.json, lockfiles, every node_modules and what its
                .gitignore files ignore.
  --out <file>  Where to write it (default dist/app.wbn). "[hash]" in the name
                becomes the first 12 hex digits of the bundle's SHA-256.
  -h, --help    Show this help.

The bundle needs a web app manifest: the one index.html links, else
manifest.webmanifest or manifest.json. With none, appos-pack writes a
manifest.webmanifest into the bundle (named for the page's <title>, else
package.json's name; its description; icon*.png/svg as icons) and says so.

A site with no bundler, in package.json:
  "scripts": { "build": "appos-pack . --out dist/app.wbn" }
`;

/** Runs appos-pack with `args`; the exit code. */
async function main(args: string[]): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({ args, allowPositionals: true, options: { out: { type: "string" }, help: { type: "boolean", short: "h" } } });
  } catch (e) {
    process.stderr.write(`appos-pack: ${(e as Error).message}\n\n${HELP}`);
    return 2;
  }
  const { values, positionals } = parsed;
  if (values.help) {
    process.stdout.write(HELP);
    return 0;
  }
  if (positionals.length !== 1) {
    process.stderr.write(`appos-pack: name one folder to pack.\n\n${HELP}`);
    return 2;
  }
  const [dir] = positionals;
  const out = values.out ?? "dist/app.wbn";
  try {
    const r = await pack({ dir, out });
    if (r.manifest) console.log(`appos: ${dir} has no web app manifest; wrote a default manifest.webmanifest ("${r.manifest.name}") into the bundle`);
    console.log(`appos: packed ${relative(process.cwd(), resolve(dir)) || "."} into ${relative(process.cwd(), r.out)} (${r.files} files, ${Math.round(r.size / 1024)} KB)`);
    return 0;
  } catch (e) {
    process.stderr.write(`appos-pack: ${(e as Error).message}\n`);
    return 1;
  }
}

process.exitCode = await main(process.argv.slice(2));
