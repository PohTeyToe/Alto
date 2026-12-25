// The window's folder as the terminal's Linux sees it at /workspace (linux.ts): an unkernel Fs, which its kernel
// serves to the guest over 9p, on the page's store.ts. Paths come normalised, with no "." or "..", so a guest path
// joined to the folder never leaves it. The store keeps whole files, so an open file is read once and written back
// when the guest syncs or closes it, and within a second of a write while it stays open (the editor sees a log grow,
// and a save there isn't undone by a close much later); every fid on one path shares that copy. The extension's file system reports its
// own changes, so the guest's are reported here (`changed`), for the page to pass on (options/store-port.ts).
//
// The editor changes files too, and Linux's 9p client gets a file wrong that grows on this side: it takes everything
// past the size it first saw for zeros (netfs's zero_point, which a refreshed size doesn't move; Linux 7.3.8). So a
// file that grew here gets another inode number, for the guest to start on it afresh, and every file has version 0:
// the guest then reads an open one from here, never from its page cache. Mapped reads (git's of a big file) go through
// the page cache all the same, which is why the version alone isn't enough.
import type { Fs, FsAttr, FsFile } from "unkernel";
import { CHANGED, type ChangeType, CREATED, createDirectory, DELETED, DIRECTORY, type Entry, FILE, readDirectory, readFileEntry, remove, rename, stat, StoreError, type StoreErrorCode, writeFile } from "./store";

const ERRNO: Record<StoreErrorCode, string> = { FileNotFound: "ENOENT", FileExists: "EEXIST", FileNotADirectory: "ENOTDIR", FileIsADirectory: "EISDIR", NoPermissions: "EACCES", NotEmpty: "ENOTEMPTY" };

/** An error the guest gets as `code`, the way unkernel reads Node's fs errors. */
const errno = (code: string, path: string) => Object.assign(new Error(`${code}: ${path}`), { code });

/** Runs a store call, with its StoreErrors as the errnos they mean. */
async function guard<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    throw error instanceof StoreError ? errno(ERRNO[error.code], error.path) : error;
  }
}

/** A file the guest has open: its bytes up to `size`, in a buffer that grows by doubling. */
interface Open {
  path: string;
  buffer: Uint8Array;
  size: number;
  ctime: number;
  mtime: number;
  /** What the store had when the copy was read (stampOf; "" since the copy was written back), and when that was last checked. */
  stamp: string;
  checked: number;
  refs: number;
  dirty: boolean;
  /** Removed or replaced while open: nothing is written back. */
  gone: boolean;
  /** A rename of it (or over it) under way: settles once its path and `gone` are final. */
  moving?: Promise<void>;
  /** Its bytes on their way to the store. */
  writing?: Promise<void>;
  /** Writes it back while it stays open. */
  timer?: ReturnType<typeof setTimeout>;
}

/** How long an open file's copy is used before the store is asked whether the file changed: as long as the guest trusts what it knows. */
const TRUSTED_MS = 1000;
/** How soon a write is in the store when the file stays open. */
const WRITE_BACK_MS = 1000;

/** git maps files over this size rather than reading them. */
const MAPPED = 32 * 1024;

const stampOf = (stored: { data: Uint8Array; ctime: number; mtime: number }) => `${stored.ctime} ${stored.mtime} ${stored.data.length}`;

/** The folder `root` of the store in `db` as an Fs. `changed` hears each change the guest makes, by store path. */
export function storeFs(db: IDBDatabase, root: string, changed: (type: ChangeType, path: string) => void): Fs {
  const at = (path: string) => (path === "/" ? root : root + path);
  const open = new Map<string, Open>();
  /** By path, up to where the guest knows a file has bytes, and the inode number it has since it grew here (unkernel derives one from the path until then). */
  const known = new Map<string, { size: number; ino?: number }>();
  let lastIno = 0;

  /** The attributes of the file at `path` for a guest that looks it up; it gets a new inode number when it grew here. */
  const fileAttr = (path: string, { size, mtime, ctime }: { size: number; mtime: number; ctime: number }): FsAttr => {
    const before = known.get(path);
    const grew = before && size > before.size;
    // A program that has it open would never see its size change again (`tail -f` starts over each second), so a file too
    // small to be mapped gets its number once it's closed.
    if (!(grew && size <= MAPPED && open.has(path))) known.set(path, { size, ino: grew ? ++lastIno : before?.ino });
    const ino = known.get(path)?.ino;
    return { type: "file", size, mtimeMs: mtime, ctimeMs: ctime, version: 0, ino };
  };

  /** Reads an open file's copy again when the file changed here; not while it holds writes of the guest's. */
  const renew = async (file: Open) => {
    if (file.dirty || file.gone || file.moving || file.writing || Date.now() - file.checked < TRUSTED_MS) return;
    file.checked = Date.now();
    const { path } = file;
    // Deleted here: the guest keeps what it has open.
    const stored = await readFileEntry(db, path).catch(() => undefined);
    if (!stored || file.dirty || file.gone || file.moving || file.writing || file.path !== path || stampOf(stored) === file.stamp) return;
    Object.assign(file, { buffer: stored.data, size: stored.data.length, ctime: stored.ctime, mtime: stored.mtime, stamp: stampOf(stored) });
  };

  const flush = async (file: Open): Promise<void> => {
    // A rename under way decides where it's written, or whether: wait for it, then write at the path it leaves. A
    // write under way may be of older bytes, and may fail: wait for it, then write what it left.
    while (file.moving || file.writing) await (file.moving ?? file.writing);
    if (!file.dirty || file.gone) return;
    clearTimeout(file.timer);
    file.timer = undefined;
    file.dirty = false;
    file.stamp = "";
    // The path it's written at: a rename may move the file on while the write is under way.
    const { path } = file;
    const written = guard(() => writeFile(db, path, file.buffer.slice(0, file.size), { create: true, overwrite: true }));
    file.writing = written.then(
      () => (file.writing = undefined),
      () => {
        file.writing = undefined;
        file.dirty = true;
      },
    );
    changed((await written) ? CREATED : CHANGED, path);
  };

  /** The guest changed the file's copy. */
  const touch = (file: Open) => {
    file.mtime = Date.now();
    file.dirty = true;
    // One that fails is tried again, and reported, when the guest syncs or closes the file.
    file.timer ??= setTimeout(() => {
      file.timer = undefined;
      flush(file).catch(() => {});
    }, WRITE_BACK_MS);
  };

  const resize = (file: Open, size: number) => {
    if (size > file.buffer.length) {
      const grown = new Uint8Array(Math.max(size, file.buffer.length * 2));
      grown.set(file.buffer.subarray(0, file.size));
      file.buffer = grown;
    } else if (size < file.size) {
      file.buffer.fill(0, size, file.size);
    }
    file.size = size;
    touch(file);
  };
  /** The guest cut or extended the file: past `size`, and past what it knew, it takes it for zeros. */
  const truncate = (file: Open, size: number) => {
    resize(file, size);
    const guest = known.get(file.path);
    if (guest && size < guest.size) guest.size = size;
  };

  /** Every open file at `path` or under it. */
  const openUnder = (path: string) => [...open.values()].filter((file) => file.path === path || file.path.startsWith(`${path}/`));

  const handle = (file: Open, append = false): FsFile => {
    // The guest goes on with the inode it opened, whatever number the path has since.
    const ino = known.get(file.path)?.ino;
    return {
      async read(offset, length) {
        await renew(file);
        return file.buffer.slice(offset, Math.min(offset + length, file.size));
      },
      async write(offset, data) {
        await renew(file);
        // The guest's end may be from before the editor's last save.
        const start = append ? file.size : offset;
        const end = start + data.length;
        if (end > file.size) resize(file, end);
        file.buffer.set(data, start);
        touch(file);
        const guest = known.get(file.path);
        if (guest && end > guest.size) guest.size = end;
        return data.length;
      },
      async getattr() {
        await renew(file);
        return { type: "file", size: file.size, mtimeMs: file.mtime, ctimeMs: file.ctime, version: 0, ino };
      },
      setattr(attr) {
        if (attr.size !== undefined) truncate(file, attr.size);
      },
      fsync: () => flush(file),
      async close() {
        await flush(file);
        if (--file.refs === 0 && open.get(file.path) === file) open.delete(file.path);
      },
    };
  };

  /** The file at `path`, open, from the copy already open there or else the store (`data`, when known). */
  const acquire = async (path: string, data?: Uint8Array): Promise<Open> => {
    let file = open.get(path);
    if (!file) {
      const now = Date.now();
      const stored = data ? { data, ctime: now, mtime: now } : await guard(() => readFileEntry(db, path));
      // Another open of this path may have made its copy during the read: share that one.
      file = open.get(path);
      if (!file) {
        file = { path, buffer: stored.data, size: stored.data.length, ctime: stored.ctime, mtime: stored.mtime, stamp: stampOf(stored), checked: now, refs: 0, dirty: false, gone: false };
        open.set(path, file);
      }
    }
    file.refs++;
    return file;
  };

  const forget = (path: string) => {
    for (const file of openUnder(path)) {
      file.gone = true;
      open.delete(file.path);
    }
  };

  return {
    async getattr(path) {
      const full = at(path);
      const file = open.get(full);
      if (file) {
        await renew(file);
        return fileAttr(full, file);
      }
      const entry = await guard(() => stat(db, full));
      return entry.type === DIRECTORY ? { type: "dir", mtimeMs: entry.mtime, ctimeMs: entry.ctime } : fileAttr(full, entry);
    },
    async readdir(path) {
      const entries = await guard(() => readDirectory(db, at(path)));
      return entries.map(([name, type]) => ({ name, type: type === DIRECTORY ? "dir" : "file" }));
    },
    async open(path, flags) {
      const file = await acquire(at(path));
      if (flags.truncate) truncate(file, 0);
      return handle(file, flags.append);
    },
    async create(path, _mode) {
      const full = at(path);
      await guard(() => writeFile(db, full, new Uint8Array(), { create: true, overwrite: false }));
      // A new file: a copy still open from a file that was here before (moved or deleted outside this Fs) isn't its.
      forget(full);
      known.set(full, { size: 0, ino: known.get(full)?.ino });
      changed(CREATED, full);
      return handle(await acquire(full, new Uint8Array()));
    },
    async mkdir(path, _mode) {
      await guard(() => createDirectory(db, at(path)));
      changed(CREATED, at(path));
    },
    async remove(path, dir) {
      const full = at(path);
      // Not recursive: a folder must be empty, and the entry of the type asked for, both checked as it's removed (a save
      // may land in it, or a file take its place, after a check here).
      await guard(() => remove(db, full, { recursive: false, type: dir ? DIRECTORY : FILE }));
      forget(full);
      changed(DELETED, full);
    },
    async rename(from, to) {
      const [source, target] = [at(from), at(to)];
      if (source === target) return void (await guard(() => stat(db, source)));
      // Open files move before the move's transaction starts: what it replaces writes nothing back, and files open
      // under the old path go on under the new one. A move that fails puts them back. A flush (close, fsync) begun
      // meanwhile waits for the move to settle, so it writes at the path the file ends up at, never at the target of a
      // move that failed.
      const replaced = openUnder(target);
      const moved = openUnder(source);
      const place = (files: Open[], from: string, to: string) => {
        for (const file of files) open.delete(file.path);
        for (const file of files) open.set((file.path = to + file.path.slice(from.length)), file);
      };
      for (const file of replaced) {
        file.gone = true;
        open.delete(file.path);
      }
      place(moved, source, target);
      let settle!: () => void;
      const settled = new Promise<void>((resolve) => (settle = resolve));
      for (const file of [...replaced, ...moved]) file.moving = settled;
      try {
        // What it replaces is checked in the move's own transaction (emptyOnly): a file saved there meanwhile stays.
        await guard(() => rename(db, source, target, { overwrite: true, emptyOnly: true }));
      } catch (error) {
        place(moved, target, source);
        for (const file of replaced) {
          if (open.has(file.path)) continue;
          file.gone = false;
          open.set(file.path, file);
        }
        throw error;
      } finally {
        for (const file of [...replaced, ...moved]) if (file.moving === settled) file.moving = undefined;
        settle();
      }
      changed(DELETED, source);
      changed(CREATED, target);
    },
    async setattr(path, attr) {
      const full = at(path);
      // Modes, owners and times aren't kept; a size truncates or extends the file.
      if (attr.size === undefined) return void (await guard(() => stat(db, full)));
      const file = await acquire(full);
      truncate(file, attr.size);
      await handle(file).close!();
    },
  };
}
