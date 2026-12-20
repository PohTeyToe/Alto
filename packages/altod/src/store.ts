// altod's own records, in one SQLite file beside (never inside) the boxes' folders: who owns this host, the shells
// signed in to it, the builds it keeps, and each LiveWorker file.
import { randomBytes } from "node:crypto";
import { existsSync, linkSync, lstatSync, rmSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { DBAT_TABLES, type DbatSql, type Deployed } from "./kit.ts";

export interface Owner {
  /** The user id LiveWorkers see as `user`: made once, never shown as a name. */
  id: string;
  name: string;
  /** scrypt$<N>$<r>$<p>$<salt>$<hash>, base64url (password.ts). */
  password: string;
}

export interface TokenRow {
  jkt: string;
  clientId: string;
  /** The origin requests with this token must come from (the client_id's). */
  clientOrigin: string;
  created: number;
}

export interface FileRow {
  /** "<Class>-<key>", the id on the host's wire. */
  id: string;
  did: string;
  className: string;
  /** The build the file runs (a bundle hash). */
  build: string;
  /** The build whose onUpgrade last ran, or the first build that ran: null until a box started. */
  ran: string | null;
  home: boolean;
  created: number;
  updated: number;
}

export interface BuildRow {
  hash: string;
  did: string;
  record: Deployed;
  kept: number;
}

export interface ReportRow {
  code: string;
  message: string;
  route?: string;
  count: number;
}

/** The most error reports kept per app; the oldest go first. */
const REPORTS_PER_APP = 200;
const SQLITE_BUSY = 5;

export type Store = ReturnType<typeof openStore>;

export const fileMinute = (at: number) => Math.floor(at / 60_000) * 60_000;

/**
 * The host's database in its data folder: altod.sqlite, or apposd.sqlite in a folder made before the rename (Dec 2026),
 * which openStore renames once its checks pass and no altod has it open; a folder that somehow has both uses the old one.
 */
export function storePath(dataDir: string): string {
  const old = join(dataDir, OLD_DB);
  return existsSync(old) ? old : join(dataDir, "altod.sqlite");
}
const OLD_DB = "apposd.sqlite";

function openExisting(path: string, timeout = 0) {
  const at = pathToFileURL(path);
  at.searchParams.set("mode", "rw");
  return new DatabaseSync(at, { timeout });
}

// Keep the database locked until the move finishes. A peer can switch back to WAL between the two
// statements, and BEGIN EXCLUSIVE in WAL mode still allows readers.
function lockIdle(path: string): DatabaseSync | "busy" | undefined {
  let db: DatabaseSync | undefined;
  try {
    db = openExisting(path);
    db.exec("PRAGMA journal_mode = DELETE; BEGIN EXCLUSIVE");
    if (db.prepare("PRAGMA journal_mode").get()?.journal_mode === "delete") return db;
    db.close();
    return "busy";
  } catch (e) {
    db?.close();
    return ((e as { errcode?: number }).errcode ?? 0) % 256 === SQLITE_BUSY ? "busy" : undefined;
  }
}

/**
 * Whether no other connection has the database at `path` open, which every running altod does: SQLite leaves WAL mode
 * only for its one connection. It is left in rollback mode, its -wal and -shm files gone with the close, so its one
 * file can move; the next open (openStore) turns WAL on again. False for anything that isn't a database it can open.
 * It opens and changes the file: only for one checkPlace passed.
 */
export function idle(path: string): boolean {
  const db = lockIdle(path);
  if (typeof db !== "object") return false;
  db.close();
  return true;
}

/**
 * Moves the database at `path` to `renamed` if no connection has it open: what happened, "busy" if one has, or
 * "stuck" where no altod can move it (or it doesn't open, which opening it under its own name then reports).
 */
function moveIfIdle(path: string, renamed: string): "moved" | "gone" | "stuck" | "busy" {
  const db = lockIdle(path);
  if (db === "busy") return "busy";
  if (!db) return "stuck";
  try {
    // A link never replaces a peer's database. Where links aren't supported, keep using the old name.
    try {
      linkSync(path, renamed);
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (code === "ENOENT") return "gone";
      if (code && STUCK.includes(code)) return "stuck";
      throw e;
    }
    try {
      unlinkSync(path);
    } catch (e) {
      // Undo only our link. A crash between link and unlink leaves both names for checkPlace to refuse.
      const old = lstatSync(path, { bigint: true, throwIfNoEntry: false });
      const next = lstatSync(renamed, { bigint: true, throwIfNoEntry: false });
      if (!old || !next || old.dev !== next.dev || old.ino !== next.ino) throw e;
      unlinkSync(renamed);
      return "stuck";
    }
    return "moved";
  } finally {
    db.close();
  }
}
/** Why a link fails for every altod in the folder alike: the new name is taken, or the file system refuses links. */
const STUCK = ["EEXIST", "EPERM", "EACCES", "ENOTSUP", "EOPNOTSUPP", "ENOSYS", "EXDEV"];

/** Whether the folder refuses hard links, tried on a file of its own, not the database. */
function linksRefused(dir: string): boolean {
  const probe = join(dir, `.altod-link-${randomBytes(8).toString("hex")}`);
  try {
    writeFileSync(probe, "", { mode: 0o600 });
    linkSync(probe, `${probe}.2`);
    return false;
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    return !!code && STUCK.includes(code) && code !== "EEXIST";
  } finally {
    rmSync(probe, { force: true });
    rmSync(`${probe}.2`, { force: true });
  }
}

/**
 * The checks before altod opens the database at `path`: its folder is one this account owns with mode 0700, and the
 * file, if there, a regular one with no symbolic or hard links. Throws why not (`ifMissing` for a missing folder or file).
 */
export function checkPlace(path: string, ifMissing?: Error): void {
  // The folder protects both SQLite's files and the boxes. mkdir's mode only applies to new folders.
  const dataDir = dirname(path);
  const dir = statSync(dataDir, { throwIfNoEntry: false });
  if (!dir && ifMissing) throw ifMissing;
  if (!dir?.isDirectory() || dir.uid !== process.geteuid?.() || (dir.mode & 0o777) !== 0o700) {
    throw new Error(
      `Use a private --data folder you own (mode 0700). If ${JSON.stringify(dataDir)} is your dedicated altod folder, run chmod 700 on it and retry.`,
    );
  }
  const file = lstatSync(path, { throwIfNoEntry: false });
  if (!file && ifMissing) throw ifMissing;
  if (file && (!file.isFile() || file.nlink !== 1)) {
    throw new Error(`Keep ${JSON.stringify(path)} as a regular file inside the private --data folder, without symbolic or hard links.`);
  }
}

/**
 * Only init may create a database, and only as altod.sqlite. WAL only ever runs on altod.sqlite, or on apposd.sqlite
 * where no altod can move it: two WAL indexes on one file (apposd.sqlite-wal beside altod.sqlite-wal) lose writes.
 * Other callers pass their error for a missing host.
 */
export function openStore(given: string, ifMissing?: Error) {
  const db = basename(given) === OLD_DB ? openOld(given, ifMissing) : openAt(given, ifMissing);
  try {
    return initializeStore(db, !ifMissing);
  } catch (e) {
    try {
      db.close();
    } catch {
      // Keep the original setup error if closing also fails.
    }
    throw e;
  }
}

/**
 * apposd.sqlite, from a folder made before the rename (Dec 2026): moved to altod.sqlite first, once no connection has
 * it open. A peer may move it whenever it is idle, so it opens under the old name only where no altod can move it: the
 * new name is taken, or the folder refuses links.
 */
function openOld(old: string, ifMissing?: Error): DatabaseSync {
  const renamed = join(dirname(old), "altod.sqlite");
  for (let waited = 0; ; waited += BUSY_WAIT_MS) {
    if (!lstatSync(old, { throwIfNoEntry: false })) return openAt(renamed, ifMissing);
    checkPlace(old);
    const moved = lstatSync(renamed, { throwIfNoEntry: false }) ? "stuck" : moveIfIdle(old, renamed);
    if (moved === "stuck" || (moved === "busy" && linksRefused(dirname(old)))) {
      try {
        return openAt(old, ifMissing);
      } catch (e) {
        if (lstatSync(old, { throwIfNoEntry: false })) throw e;
        continue;
      }
    }
    if (moved !== "busy") continue;
    if (waited >= MAX_BUSY_WAIT_MS) {
      throw new Error(
        `${JSON.stringify(old)} stayed open in another process, so it can't move to altod.sqlite. Stop that process (an altod from before the rename) and retry.`,
      );
    }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, BUSY_WAIT_MS);
  }
}
const BUSY_WAIT_MS = 50;
const MAX_BUSY_WAIT_MS = 5_000;

function openAt(path: string, ifMissing?: Error): DatabaseSync {
  checkPlace(path, ifMissing);
  try {
    if (ifMissing) return openExisting(path);
    // Two init commands can reach the schema or the owner insert together. Let SQLite serialize their writes.
    return basename(path) === OLD_DB ? openExisting(path, 1_000) : new DatabaseSync(pathToFileURL(path), { timeout: 1_000 });
  } catch (e) {
    if (ifMissing && !existsSync(path)) throw ifMissing;
    throw e;
  }
}

function initializeStore(db: DatabaseSync, retryBusy: boolean) {
  try {
    db.exec("PRAGMA journal_mode = WAL");
  } catch (e) {
    // Switching to WAL can fail without waiting if both initializers hold read locks. Wait for the
    // other writer with BEGIN IMMEDIATE, then retry the switch outside the transaction.
    if (!retryBusy || (e as { errcode?: number }).errcode !== SQLITE_BUSY) throw e;
    db.exec("BEGIN IMMEDIATE; COMMIT; PRAGMA journal_mode = WAL");
  }
  db.exec(`
    PRAGMA synchronous = NORMAL;
    CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS tokens (hash TEXT PRIMARY KEY, jkt TEXT NOT NULL, client_id TEXT NOT NULL, client_origin TEXT NOT NULL, created INTEGER NOT NULL, used INTEGER);
    CREATE TABLE IF NOT EXISTS builds (hash TEXT PRIMARY KEY, did TEXT NOT NULL, record TEXT NOT NULL, kept INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS builds_did ON builds (did);
    CREATE TABLE IF NOT EXISTS files (id TEXT PRIMARY KEY, did TEXT NOT NULL, class TEXT NOT NULL, build TEXT NOT NULL, ran TEXT, home INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL, updated INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS files_did ON files (did);
    CREATE TABLE IF NOT EXISTS file_deletions (id TEXT PRIMARY KEY, did TEXT NOT NULL);
    CREATE TRIGGER IF NOT EXISTS queue_file_deletion AFTER DELETE ON files BEGIN
      INSERT INTO file_deletions (id, did) VALUES (OLD.id, OLD.did);
    END;
    CREATE TABLE IF NOT EXISTS reports (n INTEGER PRIMARY KEY, did TEXT NOT NULL, at INTEGER NOT NULL, code TEXT NOT NULL, message TEXT NOT NULL, route TEXT, count INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, secret TEXT NOT NULL, created INTEGER NOT NULL, expires INTEGER NOT NULL);
  `);
  // The app tokens' record (the kit's DbatRecord): broker cookies, refresh families, the shells let in.
  for (const table of DBAT_TABLES) db.exec(table);

  type Row = Record<string, unknown>;
  const fileOf = (r: Row): FileRow => ({
    id: r.id as string,
    did: r.did as string,
    className: r.class as string,
    build: r.build as string,
    ran: (r.ran as string | null) ?? null,
    home: r.home === 1,
    created: r.created as number,
    updated: r.updated as number,
  });
  const buildOf = (r: Row): BuildRow => ({
    hash: r.hash as string,
    did: r.did as string,
    record: JSON.parse(r.record as string) as Deployed,
    kept: r.kept as number,
  });

  return {
    close: () => db.close(),

    /** This database for the kit's DbatRecord. */
    dbat: {
      exec(query: string, ...bindings: unknown[]) {
        const rows = db.prepare(query).all(...(bindings as SQLInputValue[]));
        return { toArray: () => rows as Record<string, unknown>[] };
      },
    } satisfies DbatSql,

    /** A value kept under `k` (JSON), or undefined. */
    meta<T>(k: string): T | undefined {
      const r = db.prepare("SELECT v FROM meta WHERE k = ?").get(k);
      return r ? (JSON.parse(r.v as string) as T) : undefined;
    },
    setMeta(k: string, v: unknown) {
      db.prepare("INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v").run(k, JSON.stringify(v));
    },

    /** The owner's sign-ins on the host's own pages: a session's secret's hash, and when it ends. */
    session(id: string): { secret: string; expires: number } | undefined {
      const r = db.prepare("SELECT secret, expires FROM sessions WHERE id = ?").get(id);
      return r ? { secret: r.secret as string, expires: r.expires as number } : undefined;
    },
    addSession(id: string, secret: string, created: number, expires: number) {
      db.prepare("DELETE FROM sessions WHERE expires <= ?").run(created);
      db.prepare("INSERT INTO sessions (id, secret, created, expires) VALUES (?, ?, ?, ?)").run(id, secret, created, expires);
    },
    endSession(id: string) {
      db.prepare("DELETE FROM sessions WHERE id = ?").run(id);
    },
    /** Every sign-in on the host's pages ends, and every app token's cookie with it (a new password). */
    endAllSessions() {
      db.exec("DELETE FROM sessions; DELETE FROM brokers; DELETE FROM families; DELETE FROM spent; DELETE FROM shells");
    },
    /** Whether a shell on `origin` is signed in over alto-host/v1: the owner approved it with their password. */
    shellSignedIn(origin: string): boolean {
      return db.prepare("SELECT 1 FROM tokens WHERE client_origin = ? LIMIT 1").get(origin) !== undefined;
    },
    /** The origins of the shells signed in over alto-host/v1, sorted. */
    shellOrigins(): string[] {
      return db
        .prepare("SELECT DISTINCT client_origin FROM tokens ORDER BY client_origin")
        .all()
        .map((r) => r.client_origin as string);
    },

    owner(): Owner | undefined {
      const r = db.prepare("SELECT v FROM meta WHERE k = 'owner'").get();
      return r ? (JSON.parse(r.v as string) as Owner) : undefined;
    },
    createOwner(owner: Owner): boolean {
      const { changes } = db
        .prepare("INSERT INTO meta (k, v) VALUES ('owner', ?) ON CONFLICT (k) DO NOTHING")
        .run(JSON.stringify(owner));
      return changes === 1;
    },
    setOwner(owner: Owner) {
      db.prepare("INSERT INTO meta (k, v) VALUES ('owner', ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v").run(JSON.stringify(owner));
    },

    token(hash: string): TokenRow | undefined {
      const r = db.prepare("SELECT jkt, client_id, client_origin, created FROM tokens WHERE hash = ?").get(hash);
      return r ? { jkt: r.jkt as string, clientId: r.client_id as string, clientOrigin: r.client_origin as string, created: r.created as number } : undefined;
    },
    addToken(hash: string, row: TokenRow) {
      db.prepare("INSERT INTO tokens (hash, jkt, client_id, client_origin, created) VALUES (?, ?, ?, ?, ?)").run(
        hash,
        row.jkt,
        row.clientId,
        row.clientOrigin,
        row.created,
      );
    },
    usedToken(hash: string, at: number) {
      db.prepare("UPDATE tokens SET used = ? WHERE hash = ?").run(at, hash);
    },
    /**
     * Signs one shell out, and with it every sign-in on the host's own pages and every app token's cookie: a sign-in
     * there isn't tied to a device, so this is the only way a lost laptop's apps stop getting tokens. Other devices
     * keep their place; their apps ask for the password once more. The shell's approval for app tokens ends with
     * its last device.
     */
    revokeToken(hash: string): boolean {
      const row = db.prepare("SELECT client_origin FROM tokens WHERE hash = ?").get(hash);
      if (!row) return false;
      const origin = row.client_origin as string;
      db.exec("BEGIN");
      try {
        db.prepare("DELETE FROM tokens WHERE hash = ?").run(hash);
        db.exec("DELETE FROM sessions; DELETE FROM brokers; DELETE FROM families; DELETE FROM spent");
        if (!db.prepare("SELECT 1 FROM tokens WHERE client_origin = ? LIMIT 1").get(origin)) {
          db.prepare("DELETE FROM shells WHERE origin = ?").run(origin);
        }
        db.exec("COMMIT");
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
      return true;
    },
    /** Every sign-in: its hash (whose start names it to the owner), whom it's for, and when it was made and last used. */
    tokens(): { hash: string; clientId: string; created: number; used: number | null }[] {
      return (db.prepare("SELECT hash, client_id, created, used FROM tokens ORDER BY created").all() as Record<string, unknown>[]).map((r) => ({
        hash: r.hash as string,
        clientId: r.client_id as string,
        created: r.created as number,
        used: (r.used as number | null) ?? null,
      }));
    },
    revokeAllTokens() {
      db.exec("DELETE FROM tokens");
    },

    build(hash: string): BuildRow | undefined {
      const r = db.prepare("SELECT * FROM builds WHERE hash = ?").get(hash);
      return r ? buildOf(r) : undefined;
    },
    builds(did: string): BuildRow[] {
      return db.prepare("SELECT * FROM builds WHERE did = ? ORDER BY kept").all(did).map(buildOf);
    },
    keepBuild(row: BuildRow) {
      db.prepare("INSERT INTO builds (hash, did, record, kept) VALUES (?, ?, ?, ?) ON CONFLICT (hash) DO NOTHING").run(
        row.hash,
        row.did,
        JSON.stringify(row.record),
        row.kept,
      );
    },

    file(id: string): FileRow | undefined {
      const r = db.prepare("SELECT * FROM files WHERE id = ?").get(id);
      return r ? fileOf(r) : undefined;
    },
    files(did?: string): FileRow[] {
      const rows =
        did === undefined
          ? db.prepare("SELECT * FROM files ORDER BY created").all()
          : db.prepare("SELECT * FROM files WHERE did = ? ORDER BY created").all(did);
      return rows.map(fileOf);
    },
    homeFile(did: string): FileRow | undefined {
      const r = db.prepare("SELECT * FROM files WHERE did = ? AND home = 1").get(did);
      return r ? fileOf(r) : undefined;
    },
    addFile(row: FileRow) {
      db.prepare("INSERT INTO files (id, did, class, build, ran, home, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(
        row.id,
        row.did,
        row.className,
        row.build,
        row.ran,
        row.home ? 1 : 0,
        row.created,
        row.updated,
      );
    },
    setBuild(id: string, build: string, at: number) {
      db.prepare("UPDATE files SET build = ?, updated = ? WHERE id = ?").run(build, at, id);
    },
    setRan(id: string, ran: string) {
      db.prepare("UPDATE files SET ran = ? WHERE id = ?").run(ran, id);
    },
    touch(id: string, at: number) {
      // The shell lists whole minutes. The first commit in a newer minute must survive a restart.
      db.prepare("UPDATE files SET updated = ? WHERE id = ? AND updated < ?").run(at, id, fileMinute(at));
    },
    beginFileDeletion(id: string, did: string): boolean {
      // The trigger records the cleanup in the same transaction that takes the file out of view.
      if (db.prepare("DELETE FROM files WHERE id = ? AND did = ?").run(id, did).changes) return true;
      return db.prepare("SELECT 1 FROM file_deletions WHERE id = ? AND did = ?").get(id, did) !== undefined;
    },
    pendingFileDeletions(): string[] {
      return db.prepare("SELECT id FROM file_deletions").all().map((r) => r.id as string);
    },
    finishFileDeletion(id: string) {
      db.prepare("DELETE FROM file_deletions WHERE id = ?").run(id);
    },

    addReports(did: string, at: number, reports: ReportRow[]) {
      db.exec("BEGIN");
      try {
        const insert = db.prepare("INSERT INTO reports (did, at, code, message, route, count) VALUES (?, ?, ?, ?, ?, ?)");
        for (const r of reports) insert.run(did, at, r.code, r.message, r.route ?? null, r.count);
        db.prepare("DELETE FROM reports WHERE did = ? AND n NOT IN (SELECT n FROM reports WHERE did = ? ORDER BY n DESC LIMIT ?)").run(did, did, REPORTS_PER_APP);
        db.exec("COMMIT");
      } catch (e) {
        if (db.isTransaction) db.exec("ROLLBACK");
        throw e;
      }
    },
    reports(did: string): (ReportRow & { at: number })[] {
      return db
        .prepare("SELECT at, code, message, route, count FROM reports WHERE did = ? ORDER BY n DESC")
        .all(did)
        .map((r) => ({
          at: r.at as number,
          code: r.code as string,
          message: r.message as string,
          count: r.count as number,
          ...(r.route ? { route: r.route as string } : {}),
        }));
    },
  };
}
