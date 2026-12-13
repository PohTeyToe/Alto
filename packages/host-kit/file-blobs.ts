// Blob objects as plain files: the object store of a host that keeps its data on its own disk (a Mac).
// One folder per LiveWorker; the host picks it (under its data directory, beside the LiveWorker's SQLite file).
// Node only: the host kit exports it; the cloud never loads it.
//
// A key's folder is "_" and the key in lowercase base32: a Mac's disk ignores case, so "Photo" and "photo" as folder
// names were one folder (base32, not hex: a 128-character key in hex is past a file name's 255 bytes). Blobs kept
// before are read where they are, under the key itself (a key never starts with "_"); none is moved. On a disk that
// ignores case (a Mac's default), "Photo" and "photo" kept before shared one folder whose files can't be told apart
// by key, so none is ever deleted there. On one that keeps case apart, a folder named exactly as the key is that
// key's alone, and a part's old file goes when the part is written again or deleted.
import { mkdir, readFile, readdir, rename, rm, rmdir, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import type { BlobObjects } from "../../workers/cloud/blobs";

const BASE32 = "abcdefghijklmnopqrstuvwxyz234567";

function base32(text: string): string {
  let out = "";
  let bits = 0;
  let value = 0;
  for (const byte of new TextEncoder().encode(text)) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) out += BASE32[(value >>> (bits -= 5)) & 31];
  }
  return bits ? out + BASE32[(value << (5 - bits)) & 31] : out;
}

export function fileBlobObjects(dir: string): BlobObjects {
  const root = resolve(dir);
  // Names are "<key>/<part>" with keys the Blobs class has already checked; this only makes sure nothing leaves the folder.
  const inside = (p: string) => {
    if (p !== root && !p.startsWith(root + sep)) throw new Error("A blob's name stays inside its folder.");
    return p;
  };
  const at = (name: string) => {
    const cut = name.indexOf("/");
    return inside(resolve(root, cut < 0 ? `_${base32(name)}` : `_${base32(name.slice(0, cut))}${name.slice(cut)}`));
  };
  /** Where a blob kept before the encoded folders is. */
  const before = (name: string) => inside(resolve(root, name));
  // Whether the disk keeps "a" and "A" apart: written once in lowercase, looked for in uppercase. In doubt, it doesn't.
  let keepsCase: Promise<boolean> | undefined;
  const caseKept = () =>
    (keepsCase ??= (async () => {
      const name = `.case-${Math.random().toString(36).slice(2)}`;
      const probe = join(root, name);
      try {
        await mkdir(root, { recursive: true, mode: 0o700 });
        await writeFile(probe, "", { mode: 0o600 });
        return !(await stat(join(root, name.toUpperCase())).then(() => true, () => false));
      } catch {
        return false;
      } finally {
        await rm(probe, { force: true }).catch(() => {});
      }
    })());
  /** The part's old file, only where it is surely this key's: a disk that keeps case apart, a folder named exactly as the key. */
  const legacy = async (name: string) => {
    const key = name.slice(0, Math.max(0, name.indexOf("/")));
    if (!key || !(await caseKept())) return undefined;
    const names = await readdir(root).catch(() => [] as string[]);
    return names.includes(key) ? before(name) : undefined;
  };
  return {
    async put(name, bytes) {
      const file = at(name);
      // Whole or not at all: written beside, then moved into place; a failed write leaves no .tmp file behind.
      const write = async () => {
        await mkdir(dirname(file), { recursive: true, mode: 0o700 });
        const tmp = join(dirname(file), `.${Math.random().toString(36).slice(2)}.tmp`);
        try {
          await writeFile(tmp, bytes, { mode: 0o600 });
          await rename(tmp, file);
        } catch (e) {
          await rm(tmp, { force: true });
          throw e;
        }
      };
      try {
        await write();
      } catch (e) {
        // A delete of the key's last part may have removed its folder between the mkdir and the write.
        if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
        await write();
      }
      // Written again: the part's old file, where it is surely this key's, goes (its folder too, once empty).
      const old = await legacy(name);
      if (old) {
        await rm(old, { force: true });
        await rmdir(dirname(old)).catch(() => {});
      }
    },
    async get(name) {
      for (const file of [at(name), before(name)]) {
        try {
          return new Uint8Array(await readFile(file));
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
        }
      }
      return null;
    },
    async delete(names) {
      const folders = new Set<string>();
      for (const name of names) {
        for (const file of [at(name), await legacy(name)]) {
          if (!file) continue;
          await rm(file, { force: true });
          if (dirname(file) !== root) folders.add(dirname(file));
        }
      }
      // A key's folder goes with its last part: rmdir removes only an empty one.
      for (const folder of folders) await rmdir(folder).catch(() => {});
    },
  };
}
