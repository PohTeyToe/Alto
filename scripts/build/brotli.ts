// The shell's scripts and styles compressed as far as Brotli goes, each beside its file as <file>.br, which
// workers/dashboard/worker.ts squeezedFile answers with. Cloudflare compresses what passes through it quickly rather than
// well: a fifth more for the same file. Not in the service worker's list (scripts/build/pwa.ts), which names files by their address.
//
// It takes over a second for the largest file alone, and most files are the last build's. So it starts as soon as the
// files are known, while the rest of the build goes on, and with ALTO_BUILD_CACHE (a folder, which scripts/deploy.mjs
// gives) each result is kept there by its file's contents. A build without the folder makes the same bytes.
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { brotliCompress, brotliDecompressSync, constants } from "node:zlib";
import type { Plugin } from "vite";
import { afterBuild } from "./after-build.ts";

const compress = promisify(brotliCompress);
/** How long a kept result stays after the last build that had its file. */
const KEEP_MS = 2 * 24 * 60 * 60_000;
const SQUEEZED = /\.(?:js|css)$/;

/** Whether `small` is `file`, compressed. */
const isOf = (small: Buffer, file: Buffer) => {
  try {
    return brotliDecompressSync(small).equals(file);
  } catch {
    return false;
  }
};

/** Where results are kept from build to build, when the build is given a folder for it. */
const KEPT = process.env.ALTO_BUILD_CACHE && join(process.env.ALTO_BUILD_CACHE, "brotli");
/** What this build has compressed or is compressing, by its file's contents: a file asked for twice is compressed once. */
const begun = new Map<string, Promise<Buffer>>();

/** `file` compressed, as it is sent: once a build, and from the kept ones when it is there and still is that file. */
export function squeezed(file: Buffer): Promise<Buffer> {
  // Another Brotli may give other bytes for the same file.
  const key = createHash("sha256").update(`${process.versions.brotli}\0`).update(file).digest("hex");
  let small = begun.get(key);
  if (!small) begun.set(key, (small = squeeze(file, KEPT && join(KEPT, `${key}.br`))));
  return small;
}

async function squeeze(file: Buffer, at: string | undefined): Promise<Buffer> {
  if (at) {
    try {
      const small = readFileSync(at);
      if (isOf(small, file)) {
        utimesSync(at, new Date(), new Date());
        return small;
      }
    } catch {}
  }
  const small = await compress(file, { params: { [constants.BROTLI_PARAM_QUALITY]: constants.BROTLI_MAX_QUALITY, [constants.BROTLI_PARAM_SIZE_HINT]: file.length } });
  if (at) {
    writeFileSync(`${at}.${process.pid}`, small);
    renameSync(`${at}.${process.pid}`, at);
  }
  return small;
}

export function brotli(): Plugin {
  let dir = "";
  const kept = KEPT;
  /** What is being compressed since the bundle was made, by its path in the output. */
  const early = new Map<string, { file: Buffer; small: Promise<Buffer> }>();
  const squeeze = afterBuild("alto-brotli", async () => {
    await Promise.all(
      readdirSync(dir)
        .filter((name) => SQUEEZED.test(name))
        .map(async (name) => {
          const file = readFileSync(join(dir, name));
          const before = early.get(name);
          const small = await (before?.file.equals(file) ? before.small : squeezed(file));
          // Browsers keep these for a year: never one that isn't its file.
          if (!isOf(small, file)) throw new Error(`brotli: ${name} doesn't come back as it was`);
          writeFileSync(join(dir, `${name}.br`), small);
        }),
    );
    if (kept) for (const name of readdirSync(kept)) if (Date.now() - statSync(join(kept, name)).mtimeMs > KEEP_MS) rmSync(join(kept, name));
  });
  return {
    ...squeeze,
    configResolved(config) {
      dir = join(config.root, config.build.outDir, config.build.assetsDir);
      if (kept) mkdirSync(kept, { recursive: true });
    },
    generateBundle: {
      // After Vite's own plugins have changed what they change. A file changed later still is compressed again.
      order: "post",
      handler({ dir: out }, bundle) {
        early.clear();
        for (const [path, made] of Object.entries(bundle)) {
          if (!SQUEEZED.test(path) || !out || join(out, path, "..") !== dir) continue;
          const file = Buffer.from(made.type === "chunk" ? made.code : made.source);
          const small = squeezed(file);
          // Its failure is said where it is awaited.
          small.catch(() => {});
          early.set(path.slice(path.lastIndexOf("/") + 1), { file, small });
        }
      },
    },
  };
}
