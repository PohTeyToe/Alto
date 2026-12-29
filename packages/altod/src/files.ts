// Each LiveWorker file is a Pinboard instance (pinned by its id), and each instance keeps one box: a walled Node
// process (@assistant-ui/pinboard/sandbox) running the file's build of the app's class, unchanged, through the kit's
// boxModules. The box can touch only its own folder; what the host keeps for the file (its blobs' index and bytes, its
// sealing key, its schedules) sits in a folder of the host's beside it, which the box never reaches. Pinboard stops an
// idle file's box, sooner when another file needs its slot (server.ts closeIdleAtCapacity), and the next request, or the next
// schedule due (wakes.ts), starts it again on the same folder. A deleted file's row is gone before its instance is
// evicted and its folders removed (server.ts finishDeletion), so an instance started for it after that creates nothing.
import { AsyncLocalStorage } from "node:async_hooks";
import { hash, randomBytes } from "node:crypto";
import {
  accessSync,
  constants,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { finished } from "node:stream";
import { ReadableStream } from "node:stream/web";
import { pathToFileURL } from "node:url";
import { pinned, type Pinboard } from "@assistant-ui/pinboard";
import { SandboxError, createSandbox, type Sandbox } from "@assistant-ui/pinboard/sandbox";
import { Hono } from "hono";
import { codePath, runnableBuild } from "./bundles.ts";
import { altodCommand } from "./commands.ts";
import { HOP, boxOutbound, type Lookup } from "./egress.ts";
import { BOX_PLATFORM, Blobs, FILE_STORAGE_BYTES, NoMethodError, NotReached, Schedules, boxModules, boxPlatform, boxedLiveWorker, fileBlobObjects, releaseLess, releaseOf, type BoxPlatform, type BoxedLiveWorker, type Deployed, type ScheduleRuntime } from "./kit.ts";
import {
  LinkedBoxDatabase,
  MIN_PAGE_BYTES,
  WalTooBig,
  boxDatabaseBytes,
  boxDatabaseFile,
  boxEndsShort,
  checkPages,
  hasWalHeader,
  headerOf,
  isRetryableScheduleReadError,
  isWalDatabase,
  noRoomToOpen,
  openingFailed,
  rollsBack,
  shortPageError,
  shortWithoutRecovery,
  transaction,
  walIndex,
  type FileRow,
  type Store,
} from "./store.ts";
import type { WakeDetail } from "./wakes.ts";
import { isPlatformHeader, roleCapOf } from "../../../workers/dashboard/src/lib/cloud-headers.ts";

/** On an agent's call to a file, from server.ts alone (it drops a caller's own): the agent's name. */
export const AGENT_HEADER = "x-alto-agent";

export interface BoxLimits {
  /** Wall time for one call into the box, and for starting it. */
  callMs: number;
  /** The box's resident memory before it's stopped. */
  memoryMb: number;
}

/** A file with an instance, so holding a box slot. */
export interface ActiveFile {
  /** Stops it at once, for its deletion. */
  close: () => Promise<void>;
}

export interface FilesOptions {
  store: Store;
  activeFiles: Map<string, ActiveFile>;
  dataDir: string;
  /** The host's origin: the URL a LiveWorker's fetch() sees requests on. */
  origin: string;
  now: () => number;
  limits: BoxLimits;
  /** The most a file's own SQLite may hold. */
  storageBytes: number;
  lookup?: Lookup;
  /** altod's own lines about a file. */
  onLog?: (file: string, line: string) => void;
  /** Each line the file's app prints, and each error of its box (boxLog). */
  onAppLog?: (file: string, line: string) => void;
  /** Each try of a schedule that failed, with the app's error. */
  onScheduleError?: (file: string, line: string) => void;
  /** Wakes the file (its /control/wake) at `at`, in place of any earlier time; null: not at all. */
  setWake: (file: string, at: number | null) => void;
  /** When the wake began after box startup. A failed wake counts if it reached a handler. */
  onWoke: (file: string, at: number) => void;
  /** Queues a schedule read unless one is already waiting. */
  retryRead: (file: string, why: string) => void;
  /** Files whose schedules still need to be read on a retry or when the file opens. */
  unarmed: Set<string>;
  /** A note we couldn't settle, or a check that the selected build can run on the restored data. */
  restores: Map<string, "unread" | ((record: Deployed) => FileError | undefined)>;
  /** The file's box started and is up to date. */
  onStarted?: (file: string) => void;
  /**
   * The origins an app's own page called it from, with a token of its own this host handed that origin (the door's
   * check): env.alto.origins has them beside the shells', so the app's page passes an origin check such as Statewire's.
   * Alto makes a frame's origin from the app and the shell's own salt, so only a token names it.
   */
  appOrigins?: (did: string) => readonly string[];
}

export const boxDir = (dataDir: string, id: string) => join(dataDir, "boxes", id);
export const hostDir = (dataDir: string, id: string) => join(dataDir, "host", id);
/** What the host keeps for a file, in the host's folder for it. */
const HOST_DATABASE = "host.sqlite";
/** How long a write there waits while something else, such as a backup tool, reads it. */
const LOCK_MS = 1_000;
const SQLITE_BUSY = 5;
const SQLITE_READONLY = 8;
const SQLITE_CANTOPEN = 14;
const SQLITE_READONLY_ROLLBACK = 776;
const SQLITE_READONLY_DIRECTORY = 1544;
const SQLITE_IOERR_DELETE = 2570;
/** The key env.alto.sealKey() answers, beside it: what the app sealed can be read with no other. */
const SEAL_KEY = "seal-key";
/** Its 32 bytes in base64url. */
const SEAL_KEY_BYTES = 43;
/** Pinboard's wire REFUSAL_HEADER: each 503 Pinboard mints itself names its reason here. */
export const REFUSAL_HEADER = "pinned-refusal";
/** Pinboard's reason when every box slot is taken. */
export const CAPACITY_REFUSAL = "instance-capacity";
/** The LiveWorker's storage in its box's folder (box-entry.ts DATABASE). */
const BOX_DATABASE = "liveworker.sqlite";
/** The most a file's own SQLite may hold, in MB, unless the owner says otherwise (--storage-mb): the cloud's. */
export const DEFAULT_STORAGE_MB = FILE_STORAGE_BYTES / 1024 / 1024;

const boxRefused = (why: string) =>
  new FileError("box-start-failed", `${BOX_DATABASE} ${why}`, 503);
const restoreBox = "Stop altod and restore the file's folders from a backup.";
const shortBoxPage = () => boxRefused(`ends partway through a page. ${restoreBox}`);

/**
 * Only the box opens the app's database with SQLite. The host reads its bytes, and of what the app may have put beside
 * it no more than one commit that rewrites the whole database needs: its pages, and a few bytes for each. How much that
 * is comes from the owner's limit alone, never from the file, whose length the app sets. An update may write twice the
 * file and the limit (updateRoom), and a file within its limit makes that three times the limit.
 */
async function checkBoxPages(
  path: string,
  storageBytes: number,
  mode: "start" | "update" | "retry",
) {
  const most = storageBytes * (mode === "start" ? 1 : 3) * 1.1;
  try {
    if (mode === "update") {
      const size = await boxDatabaseBytes(path, most);
      if (size === undefined) throw boxRefused(`has no verifiable committed size. ${restoreBox}`);
      return size;
    }
    if (await boxEndsShort(path, most)) throw shortBoxPage();
    return 0;
  } catch (e) {
    if (!(e instanceof WalTooBig)) throw e;
    throw boxRefused(
      "ends partway through a page, and its -wal is too big to check for the rest. Start altod with a higher --storage-mb, or stop it and restore the file's folders from a backup.",
    );
  }
}

/**
 * Observe commits without locking the box's database. In WAL mode (header byte 18 is 2), a checkpoint can change
 * both the main file's counter and its modification time long after the commit.
 */
function commitsOf(path: string) {
  let header: Buffer | undefined;
  try {
    header = headerOf(path);
  } catch (e) {
    // Before the box first starts, it hasn't made the database yet.
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
  // The table the box makes for its kv on the first commit isn't a change.
  const counter = header?.readUInt32BE(24) ?? 1;
  const main = header?.[18] === 2 ? statSync(path, { throwIfNoEntry: false }) : undefined;
  // An empty WAL can follow a read or a TRUNCATE checkpoint. In either case keep its index.
  const wal = main && lstatSync(`${path}-wal`, { throwIfNoEntry: false });
  const log = main && (wal?.isFile() && wal.size ? `${wal.size} ${wal.mtimeMs}` : "");
  return {
    main: `${counter} ${main?.mtimeMs ?? ""}`,
    log,
    index: wal?.isFile() ? walIndex(path) : undefined,
  };
}

type Commits = ReturnType<typeof commitsOf>;

function hasNewCommit(before: Commits, after: Commits) {
  if (before.index && after.index) {
    // A checkpoint can leave the last committed frame in place or clear it. Only a commit advances iChange.
    return after.index.frame
      ? before.index.frame !== after.index.frame
      : before.index.change !== after.index.change;
  }
  if (before.main !== after.main) return true;
  // SQLite can spill pages, even restarting a checkpointed log, before a transaction rolls back.
  if (!after.log || after.index?.frame === "") return false;
  return before.log !== after.log;
}

/** Identifies a file's database or sealing key so we can tell when it's been replaced. */
function dataAt(path: string): string | undefined {
  const s = statSync(path, { throwIfNoEntry: false });
  if (!s?.isFile()) return;
  // Each database must hold at least one page.
  if (basename(path) === SEAL_KEY ? s.size !== SEAL_KEY_BYTES : s.size < MIN_PAGE_BYTES) return;
  return `${s.dev}:${s.ino}`;
}

/**
 * Makes a file's sealing key before its first start, where it has none, or one an altod from before Dec 26, 2026 was cut
 * off writing. Only while nothing else was ever kept for the file: whatever else is there may be sealed with the key it
 * had, which a new one could never read, so checkData refuses it.
 */
function makeSealKey(dataDir: string, id: string) {
  const own = hostDir(dataDir, id);
  const path = join(own, SEAL_KEY);
  const tmp = `${path}.tmp`;
  const inside = (dir: string) => (lstatSync(dir, { throwIfNoEntry: false }) ? readdirSync(dir) : []);
  const key = lstatSync(path, { throwIfNoEntry: false });
  if (key && !(key.isFile() && key.size < SEAL_KEY_BYTES)) return;
  if (inside(boxDir(dataDir, id)).length || inside(own).some((name) => name !== SEAL_KEY && name !== basename(tmp))) return;
  mkdirSync(own, { recursive: true, mode: 0o700 });
  // Whole at its name or not there: altod may be killed at any moment.
  writeFileSync(tmp, randomBytes(32).toString("base64url"), { mode: 0o600, flush: true });
  renameSync(tmp, path);
}

/** A file's schedules, by the shared rules, in its host SQLite. */
const schedulesIn = (
  getDb: () => DatabaseSync,
  id: string,
  o: Pick<FilesOptions, "now" | "setWake" | "unarmed">,
  log?: ScheduleRuntime["log"],
) =>
  new Schedules({
    exec: (q, ...a) =>
      getDb()
        .prepare(q)
        .all(...a),
    atomic: (fn) => transaction(getDb(), fn),
    setAlarm: (at) => {
      o.setWake(id, at);
      // An overdue wake can check this file again before arm() resolves.
      o.unarmed.delete(id);
    },
    now: o.now,
    ...(log ? { log } : {}),
  });

/** A file's host SQLite. In its journal mode a commit can be undone by a power cut unless the folder is synced too (EXTRA). */
function openHostDb(path: string, timeoutMs = LOCK_MS): DatabaseSync {
  if (existsSync(path)) {
    const header = rollsBack(path) ? headerOf(path) : checkPages(path);
    if (hasWalHeader(header)) checkWalAccess(path);
  }
  const db = new DatabaseSync(pathToFileURL(path), { timeout: timeoutMs });
  try {
    db.exec("PRAGMA synchronous = EXTRA");
    checkPages(path, db);
    return db;
  } catch (e) {
    db.close();
    throw e;
  }
}

/** Check WAL permissions and report whether even a read needs to create a sidecar. */
function checkWalAccess(path: string, code?: number): boolean {
  const wal = lstatSync(`${path}-wal`, { throwIfNoEntry: false });
  const shm = lstatSync(`${path}-shm`, { throwIfNoEntry: false });
  if ((wal && !wal.isFile()) || (shm && !shm.isFile())) return false;
  const missing = !wal || !shm;
  if (code === undefined) {
    // A new -wal or -shm would stay read-only after write access to the database returns.
    if (missing) accessSync(path, constants.W_OK);
  } else if (code === SQLITE_CANTOPEN && wal) {
    accessSync(`${path}-wal`, constants.R_OK);
    if (shm) accessSync(`${path}-shm`, constants.R_OK);
    else accessSync(dirname(path), constants.W_OK);
  } else if (code === SQLITE_READONLY_DIRECTORY && !wal) {
    accessSync(dirname(path), constants.W_OK);
  }
  return missing;
}

/** SQLite gets the first read even with an empty journal. Only a denied operation merits a permission retry. */
function scheduleOpenError(path: string, error: unknown) {
  const code = (error as { errcode?: number })?.errcode;
  const mayBeWal = code === SQLITE_CANTOPEN || code === SQLITE_READONLY_DIRECTORY;
  if (!mayBeWal && code !== SQLITE_READONLY_ROLLBACK && code !== SQLITE_IOERR_DELETE) return error;
  try {
    if (!rollsBack(path)) {
      if (mayBeWal && isWalDatabase(path)) {
        const needsSidecar = checkWalAccess(path, code);
        if (needsSidecar && code === SQLITE_CANTOPEN) return openingFailed(error, dirname(path));
      }
      return error;
    }
    const journal = `${path}-journal`;
    const log = lstatSync(journal);
    const db = lstatSync(path);
    if (!log.isFile() || !db.isFile() || db.size < MIN_PAGE_BYTES) return error;
    if (code === SQLITE_CANTOPEN) {
      accessSync(path, constants.R_OK);
      accessSync(journal, constants.R_OK | constants.W_OK);
    } else if (code === SQLITE_READONLY_ROLLBACK) accessSync(path, constants.W_OK);
    else if (code === SQLITE_IOERR_DELETE) accessSync(dirname(path), constants.W_OK);
  } catch (e) {
    const { code, syscall } = e as NodeJS.ErrnoException;
    if (syscall === "access" && (code === "EACCES" || code === "EPERM")) return e;
  }
  return error;
}

function setDeleteJournal(db: DatabaseSync) {
  // No WAL, as it had until Dec 24, 2026: its log stays beside the database when that is removed while it is open or
  // altod is killed, and SQLite would write it into a copy restored there. So too, a write to a removed one is refused.
  try {
    db.exec("PRAGMA journal_mode = DELETE");
  } catch (e) {
    // Something else has an old one open: it leaves WAL when it is next opened.
    if ((e as { errcode?: number }).errcode !== SQLITE_BUSY) throw e;
  }
}

/** Which build a file's data is from: the one whose onUpgrade ran on it last, or the first that ran. */
interface DataNote {
  build: string;
  /** Its release, as another altod may not have that build. "" and 0 for one this altod knew nothing of. */
  version: string;
  number: number;
  /** A new one each time the note is written; the file's row has it too (FileRow.ranMark). */
  mark: string;
}
const NOTE_TABLES = `
  CREATE TABLE IF NOT EXISTS data_note (id INTEGER PRIMARY KEY CHECK (id = 1), build TEXT NOT NULL, version TEXT NOT NULL, number INTEGER NOT NULL, mark TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS pending_upgrade (id INTEGER PRIMARY KEY CHECK (id = 1), previous TEXT NOT NULL, build TEXT NOT NULL);
`;

/** Notes in a file's host SQLite that its data is from `build` now: with the data, so that a restore of the file's folders brings it back too. */
function noteData(db: DatabaseSync, store: Store, build: string): DataNote {
  const { version = "", build: number = 0 } = store.build(build)?.record ?? {};
  const note: DataNote = { build, version, number, mark: randomBytes(12).toString("base64url") };
  transaction(db, () => {
    db.prepare("INSERT OR REPLACE INTO data_note (id, build, version, number, mark) VALUES (1, ?, ?, ?, ?)").run(build, version, number, note.mark);
    db.exec("DELETE FROM pending_upgrade");
  });
  return note;
}

/**
 * Settles which build a file's data is from, in both databases, before anything runs on it. The note is written first and
 * then the file's row, with the note's mark. So when the marks differ, the row's write failed or the file's folders are
 * from another time or host, and the note is right. When they are the same but the builds aren't, the row was changed by
 * what knows no note (an older altod's update), and the row is right. Undefined: the file never ran.
 */
function settleBuild(
  db: DatabaseSync,
  { store, restores }: Pick<FilesOptions, "store" | "restores">,
  row: FileRow,
): DataNote | undefined {
  db.exec(NOTE_TABLES);
  let note = db.prepare("SELECT build, version, number, mark FROM data_note").get() as DataNote | undefined;
  // An altod from before the note left this when it was cut off after an update: it is as sure as one.
  const left = db.prepare("SELECT build FROM pending_upgrade").get() as { build: string } | undefined;
  // The folders are from before the note, and the row is about the data they replaced. A file that never had one takes the row's word.
  if (!note && !left && row.ranMark) {
    const error = new FileError(
      "data-unknown",
      "This file's data was put back from a copy that doesn't say which build of the app it is from, so it can't open. altod's README says how to restore such a copy (\"Attachment storage and backups\").",
      409,
    );
    restores.set(row.id, () => error);
    throw error;
  }
  const ran = left?.build ?? (note && note.mark !== row.ranMark ? note.build : row.ran);
  if (!ran) {
    restores.delete(row.id);
    return undefined;
  }
  if (left || note?.build !== ran) note = noteData(db, store, ran);
  if (row.ran !== ran || row.ranMark !== note.mark) {
    store.setRan(row.id, ran, note.mark);
    row.ran = ran;
    row.ranMark = note.mark;
  }
  // A restore can leave the selected build behind the data. Reconcile it here because the
  // host checks the build's classes before starting a box.
  const selected = row.build !== ran ? store.build(row.build) : undefined;
  const olderThanData = (record: Deployed) =>
    releaseLess(releaseOf(record), { version: note.version, build: note.number });
  if (selected && olderThanData(selected.record)) {
    if (store.build(ran)?.did !== row.did) {
      const error = new FileError(
        "build-gone",
        "This file's data is from a newer build of the app than this host has. Open it from an Alto that runs that build; it sends the build.",
        409,
      );
      restores.set(row.id, (record) => (olderThanData(record) ? error : undefined));
      throw error;
    }
    store.setBuild(row.id, ran);
    row.build = ran;
  }
  restores.delete(row.id);
  return note;
}

/**
 * At startup, settle the build before arming the next wake. Setting a wake cancels the read retry,
 * and a stale build can fail the class check before the wake opens the file.
 */
export async function armSchedules(
  o: Pick<FilesOptions, "store" | "dataDir" | "now" | "setWake" | "unarmed" | "restores">,
  file: FileRow,
  onNoteError: (why: string) => void,
  timeoutMs?: number,
): Promise<void> {
  const { id, ran } = file;
  const path = join(hostDir(o.dataDir, id), HOST_DATABASE);
  // As in checkData, don't let SQLite create a new database here.
  if (!dataAt(path)) {
    // One that never ran has none yet.
    if (!ran) return;
    throw new Error(
      `expected a regular database file of at least ${MIN_PAGE_BYTES} bytes at ${path}. Schedules wait until the file's data is restored.`,
    );
  }
  let db: DatabaseSync;
  try {
    db = openHostDb(path, timeoutMs);
  } catch (e) {
    throw scheduleOpenError(path, e);
  }
  try {
    try {
      settleBuild(db, o, file);
    } catch (e) {
      if (isRetryableScheduleReadError(e)) throw e;
      if (e instanceof FileError) {
        onNoteError(e.message);
      } else {
        o.restores.set(id, "unread");
        onNoteError(
          `Could not note which build its data is from; its next call tries again: ${messageOf(e)}`,
        );
      }
    }
    // A note can fail while its alarm is readable. Retrying just the note mustn't repeat a wake in progress.
    if (o.unarmed.has(id)) await schedulesIn(() => db, id, o).arm();
  } finally {
    db.close();
  }
}

/**
 * Starts an empty box with the host's limits, calls it and stops it, so limits Pinboard's sandbox refuses, or a machine
 * that can't wall a box in (no bubblewrap, or AppArmor keeping it from making namespaces), say so before the host
 * serves, not at every file's first call.
 */
export async function checkBoxes(limits: BoxLimits): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "altod-check-"));
  try {
    const box = await createSandbox({
      modules: { "check.js": 'export default { fetch: () => new Response("ok") };' },
      mainModule: "check.js",
      files: dir,
      limits,
    });
    try {
      const text = await (await box.fetch(new Request("http://check/"))).text();
      if (text !== "ok") throw new Error(`an empty box answered ${JSON.stringify(text)}`);
    } finally {
      await box.stop();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** A call the file can't answer: its status and the JSON the shell gets. */
export class FileError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(code: string, message: string, status: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

/**
 * A file's blobs: Blobs over its host SQLite and a folder of plain files. altod's builds of Dec 17 staged a replace's
 * first part as <key>/staged until it was copied to <key>/0, keeping what was left to do in blob_cleanup; that becomes
 * Blobs' own record once (a staged part not yet copied is the blob's first part, the rest is trash).
 */
function fileBlobs(getDb: () => DatabaseSync, dir: string, log: (line: string) => void): Blobs {
  const atomic = (fn: () => void) => transaction(getDb(), fn);
  // Without `most`, Blobs caps even a stored grant at the base room. That lets _info report it without starting this instance.
  const blobs = new Blobs({
    exec: (q, ...a) =>
      getDb()
        .prepare(q)
        .all(...a),
    objects: fileBlobObjects(dir),
    atomic,
    log: (_, { objects, error }) => log(`Could not delete ${objects} attachment part(s) no longer used (${error}). Will retry on the next write to that attachment or when the file reopens.`),
  });
  const db = getDb();
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'blob_cleanup'").get()) {
    atomic(() => {
      db.exec(`INSERT OR REPLACE INTO blob_first (key, name, at) SELECT c.key, c.name, b.at FROM blob_cleanup c JOIN blobs b ON b.key = c.key WHERE c.promote = 1`);
      db.exec(`INSERT OR IGNORE INTO blob_trash (name, key) SELECT c.key || '/0', c.key FROM blob_cleanup c JOIN blob_first f ON f.key = c.key AND f.name = c.name`);
      db.exec(`INSERT OR IGNORE INTO blob_trash (name, key) SELECT name, key FROM blob_cleanup WHERE promote = 0 OR key NOT IN (SELECT key FROM blobs)`);
      db.exec("DROP TABLE blob_cleanup");
    });
  }
  return blobs;
}

interface DatabaseIdentities {
  host: string | undefined;
  box?: string | undefined;
}

// Keep local paths with this wake for logging, out of the response and separate from concurrent calls.
export const wakeDetail = new AsyncLocalStorage<WakeDetail>();

function logOpenError(o: Pick<FilesOptions, "onLog">, id: string, line: string) {
  const wake = wakeDetail.getStore();
  if (wake) wake.hostDetail = line;
  else o.onLog?.(id, line);
}

/**
 * Refuses a file that has run and has lost a piece of its data (a backup without one of its folders, a disk that isn't
 * mounted): opened, it would get a new, empty one in its place, as if nothing were wrong. Every altod has made all
 * three before it recorded `ran`, so neither a crash nor a file from an older one brings this. One that hasn't run is
 * refused for its sealing key alone, where makeSealKey didn't dare make another. Refuses one whose databases aren't the
 * ones in `open` (by dataAt) as well: what it has open is no longer the file's.
 */
export function checkData(
  o: Pick<FilesOptions, "dataDir" | "unarmed" | "onLog">,
  { id, ran }: FileRow,
  open?: DatabaseIdentities,
) {
  const own = hostDir(o.dataDir, id);
  const dbPaths = ran ? [join(boxDir(o.dataDir, id), BOX_DATABASE), join(own, HOST_DATABASE)] : [];
  const identities = dbPaths.map(dataAt);
  const missing = dbPaths.filter((_, i) => !identities[i]);
  const [box, host] = identities;
  const sealPath = join(own, SEAL_KEY);
  if (!dataAt(sealPath)) missing.push(sealPath);
  const replaced = ran && open && (host !== open.host || (open.box && box !== open.box));
  if (!missing.length && !replaced) return dbPaths;
  // Once it opens again its schedules may be others.
  o.unarmed.add(id);
  if (!missing.length) throw new FileError("box-stopped", "This file's data was replaced on this host. Call it again to open what is there now.", 503);
  const line = `Did not open this file because its data is missing or incomplete at ${missing.join(", ")}. Stop altod first, then replace the file's whole boxes/${id} and host/${id} folders from a backup (README, "Attachment storage and backups").`;
  logOpenError(o, id, line);
  throw new FileError(
    "data-missing",
    "This file's data is missing or incomplete on this host, so it can't open. Stop altod first, then replace the file's boxes/<id> and host/<id> folders from a backup. altod's log names the affected paths.",
    409,
  );
}

type OpenOptions = Pick<FilesOptions, "dataDir" | "unarmed" | "onLog" | "retryRead">;

/** Only for a closed file. Reading a header here could drop SQLite's locks on an open database. */
export function checkColdData(o: OpenOptions, file: FileRow) {
  const [box, host] = checkData(o, file);
  if (host && shortWithoutRecovery(host)) throw openError(o, file.id, shortPageError(host));
  if (box && shortWithoutRecovery(box)) throw shortBoxPage();
}

interface Live {
  box: Sandbox.Instance;
  worker: BoxedLiveWorker;
  build: string;
  /** The origins of the latest attachment, including one the box is still receiving. */
  origins: readonly string[];
  attach: (origins: string[]) => BoxedLiveWorker;
  dead: boolean;
  /** Started for an update, with more room than the storage limit: only the update runs in it. */
  updating: boolean;
}

function openError(o: OpenOptions, id: string, e: unknown) {
  if (e instanceof FileError) return e;
  if (o.unarmed.has(id) && isRetryableScheduleReadError(e))
    o.retryRead(id, `could not read its schedules: ${messageOf(e)}`);
  const full = noRoomToOpen(e, o.dataDir);
  const line = `Could not open this file${full ? " (the disk is full)" : ""}: ${messageOf(e)}`;
  logOpenError(o, id, line);
  const message = full
    ? "This host's disk is full, so it can't open this file. Free some space there, then try again."
    : "altod couldn't open this file; its log says why.";
  return new FileError("host-error", message, 500);
}

export function fileObject(o: FilesOptions) {
  const open = openFile(o);
  return pinned(async (ctx) => {
    try {
      return await open(ctx);
    } catch (e) {
      // Answered here, in altod's words: the 500 Pinboard would give could as well be an app's own.
      const error = openError(o, ctx.id, e);
      return {
        fetch() {
          // Ended by the call: Pinboard makes an instance that ends as it opens again at once.
          ctx.abort();
          return answer(error, "host-error", 500);
        },
      };
    }
  });
}

function openFile(o: FilesOptions) {
  return async (ctx: Pinboard.Context) => {
    const id = ctx.id;
    const opened = o.store.file(id);
    // A request already reading its body can reach Pinboard after the file was deleted.
    if (!opened) {
      return {
        fetch() {
          ctx.abort();
          return Response.json({ error: "no-actor", message: "This file was deleted." }, { status: 404 });
        },
      };
    }
    const owner = o.store.owner();
    if (!owner) throw new Error(`altod has no owner in ${o.dataDir}. Run: ${altodCommand("init", o.dataDir)}`);
    const own = hostDir(o.dataDir, id);
    const sealPath = join(own, SEAL_KEY);
    if (!opened.ran) makeSealKey(o.dataDir, id);
    checkData(o, opened);
    const hostDb = join(own, HOST_DATABASE);
    let db = openHostDb(hostDb);
    // Schedules and Blobs keep their state when we replace a read-only connection.
    const getDb = () => db;
    const closeDb = () => {
      if (db.isOpen) db.close();
    };
    // Pinboard runs stop handlers in reverse order, including when setup fails during a migration.
    ctx.onStop(closeDb);
    // SQLite can open read-only and stays that way even after write access returns.
    const canWrite = () => {
      try {
        accessSync(hostDb, constants.W_OK);
        return true;
      } catch (e) {
        const { code } = e as NodeJS.ErrnoException;
        if (code === "EACCES" || code === "EPERM" || code === "EROFS") return false;
        throw e;
      }
    };
    let openedReadOnly = !canWrite();
    setDeleteJournal(db);
    db.exec("CREATE TABLE IF NOT EXISTS update_room (id INTEGER PRIMARY KEY CHECK (id = 1), build TEXT NOT NULL, bytes INTEGER NOT NULL)");
    /** The databases open here, by dataAt: the box's once it has started one. */
    const inUse: DatabaseIdentities = { host: dataAt(hostDb) };
    const blobs = fileBlobs(getDb, join(own, "blobs"), (line) => o.onLog?.(id, line));
    // Write access can return during an RPC or a stream, after withWorker checked it.
    function hostWrite<T>(operation: () => Promise<T>) {
      if (openedReadOnly && canWrite()) {
        const row = file();
        checkData(o, row, inUse);
        reopenHostDb(row);
      }
      return operation();
    }
    // A put or a delete that went through changes the file.
    async function blobWrite<T>(operation: () => Promise<T>) {
      const result = await hostWrite(operation);
      if (result) o.store.touch(id, o.now());
      return result;
    }
    const people = [{ id: owner.id, role: "owner" as const, name: owner.name }];
    // The box's own SQLite, in its folder, which the host owns and reads: a commit there is a change to the file.
    const boxDb = join(boxDir(o.dataDir, id), BOX_DATABASE);
    inUse.box = dataAt(boxDb);
    let seenCommits: Commits | undefined;
    // An edit check mustn't replace the app's answer or error, retry a schedule or interrupt cleanup.
    const sawCommits = (when: string) => {
      try {
        if (!seenCommits) return o.store.touch(id);
        const commits = commitsOf(boxDb);
        let editedAt: number | undefined;
        // Its loss isn't a change, nor another in its place (checkData).
        if (dataAt(boxDb) === inUse.box) {
          if (hasNewCommit(seenCommits, commits)) editedAt = o.now();
          seenCommits = commits;
        }
        o.store.touch(id, editedAt);
      } catch (error) {
        o.onLog?.(id, `Could not check for edits ${when}: ${messageOf(error)}`);
      }
    };
    const schedules = schedulesIn(getDb, id, o, (_, { attempt, attempts, retryInMs, message }) => {
      o.onScheduleError?.(id, retryInMs === undefined ? `onSchedule failed ${attempts} times, so this schedule is dropped: ${message}` : `onSchedule failed (try ${attempt}, the next in ${Number(retryInMs) / 1000} s): ${message}`);
    });
    const arm = async () => {
      try {
        await schedules.arm();
      } catch (e) {
        ctx.abort();
        throw openError(o, id, e);
      }
    };
    const offered = {
      profiles: () => people,
      // As the cloud's platformMembers: members and roles leave the owner out, and this host has nobody else.
      members: () => ({ owner: owner.id, members: [], roles: {} }),
      sealKey: () => readFileSync(sealPath, "utf8"),
      blobPut: (key: unknown, bytes: Uint8Array, options?: { type?: unknown; append?: unknown }) =>
        blobWrite(() => blobs.put(key, bytes, options)),
      blobHead: (key: unknown) => blobs.head(key),
      blobPart: (key: unknown, n: unknown) => blobs.part(key, n),
      blobDelete: (key: unknown) => blobWrite(() => blobs.delete(key)),
      blobList: (options?: { after?: unknown; limit?: unknown }) => blobs.list(options),
      schedule: (at: unknown, data: unknown, options?: unknown) =>
        hostWrite(() => schedules.schedule(at, data, options)),
      cancelSchedule: (schedule: unknown) => hostWrite(() => schedules.cancel(schedule)),
    } satisfies BoxPlatform;
    /** A call of `offered` as the box makes it: a file error stays in the log, as the app may pass on what a call says. */
    const pathless = ([name, call]: [string, (...args: never[]) => unknown]) => [
      name,
      async (...args: never[]) => {
        try {
          return await call(...args);
        } catch (e) {
          // By its system call: one that fails past the open, as a write to a full disk, has no path.
          if (!(e instanceof Error) || !("syscall" in e)) throw e;
          o.onAppLog?.(id, `${name} failed: ${e.message}`);
          throw new Error("altod couldn't read or write this file's data, and altod's log says why.");
        }
      },
    ];
    const platform = boxPlatform(Object.fromEntries(Object.entries(offered).map(pathless)));
    /** Who a call is for: the owner, or a viewer when the call says it is one at most (a file shown inside another app). */
    const callerOf = (request: Request) => ({ user: owner.id, roles: [roleCapOf(request) ?? "owner"] });

    const originsOf = (did: string) =>
      new Set([...o.store.shellOrigins(), ...(o.appOrigins?.(did) ?? [])]);

    let current: Live | undefined;
    let stopped = false;
    let calls = 0;
    let wake: (() => void) | undefined;
    // One start or switch at a time: two requests that both find a new build mustn't both start a box for it.
    let turn: Promise<unknown> = Promise.resolve();
    const inTurn = <T>(f: () => Promise<T>): Promise<T> => {
      const run = turn.then(f, f);
      turn = run.catch(() => {});
      return run;
    };

    const finishUpgrade = (row: FileRow) => settleBuild(db, o, row);

    /** Save twice the committed size on the first try. Retries add it to the owner's current limit. */
    const updateRoom = async (build: string, recovering: boolean) => {
      // Let SQLite roll back inside the box before measuring, without loading the app twice.
      if (recovering) {
        const recovery = await createSandbox({
          ...boxModules("export class Recovery {}", "Recovery"),
          files: boxDir(o.dataDir, id),
          limits: o.limits,
        });
        await recovery.stop();
      }
      const extra = 2 * (await checkBoxPages(boxDb, o.storageBytes, "update"));
      db.prepare("INSERT OR REPLACE INTO update_room (id, build, bytes) VALUES (1, ?, ?)").run(
        build,
        extra,
      );
      return extra;
    };

    const logBoxError = (e: SandboxError, detail?: WakeDetail) => {
      const prefix = e.code === "handler-error" ? "a call failed" : "its box ended";
      const line = `${prefix}: ${boxLog(e)}`;
      if (!detail) return o.onAppLog?.(id, line);
      // Both log lines include the measured usage, which can change on every try.
      detail.boxLimit = e.code === "memory-limit" || e.code === "cpu-limit";
      if (detail.boxLimit) {
        detail.boxDetail = { key: e.code, line };
        return;
      }
      // Each start puts a fresh temporary path in the stack. Pinboard gives us the whole message without it.
      const reason = [e.code, e.sentence, e.thrown?.name, e.thrown?.message];
      detail.boxDetail = { key: hash("sha256", JSON.stringify(reason)), line };
    };

    const start = async (row: FileRow): Promise<Live> => {
      // Setting even a null alarm cancels the startup read that can still correct a stale build.
      let from;
      try {
        from = finishUpgrade(row);
      } catch (e) {
        if (o.unarmed.has(id)) {
          // A file missing at startup has no retry yet. A missing build still needs its wake.
          if (isRetryableScheduleReadError(e))
            o.retryRead(id, `could not read its schedules: ${messageOf(e)}`);
          else await arm();
        }
        throw e;
      }
      if (o.unarmed.has(id)) await arm();
      const build = await runnableBuild(o, row.build);
      if (!build) throw new FileError("bundle-unknown", "This file's build isn't on this host any more.", 409);
      const { record } = build;
      // Another call can switch builds while server.ts reads the body after checking the class.
      if (!record.backend?.classes.includes(row.className))
        throw new FileError("no-class", `This app's backend has no class ${row.className}.`, 404);
      const code = await readFile(codePath(o.dataDir, row.build), "utf8");
      // A rollback journal can repair a short last page. The box opens SQLite before it accepts its first call.
      const recovering = !!row.ran && rollsBack(boxDb);
      if (recovering) boxDatabaseFile(boxDb);
      // An update may copy the whole file and more: refused, it would end half done and keep every call out, deletes included.
      const updating = !!row.ran && row.ran !== row.build;
      const saved = updating
        ? db.prepare("SELECT bytes FROM update_room WHERE build = ?").get(row.build)
        : undefined;
      const firstTry = updating && !saved;
      const check = () => checkBoxPages(boxDb, o.storageBytes, updating ? "retry" : "start");
      if (row.ran && !recovering && !firstTry) await check();
      // Take the baseline before the box can write. If the read fails, retry it with the start.
      seenCommits ??= commitsOf(boxDb);
      const extra = firstTry
        ? await updateRoom(row.build, recovering)
        : ((saved?.bytes as number | undefined) ?? 0);
      const box = await createSandbox({
        ...boxModules(code, row.className, {
          dropsKeys: true,
          storageBytes: o.storageBytes + extra,
        }),
        files: boxDir(o.dataDir, id),
        bindings: { [BOX_PLATFORM]: platform },
        outbound: boxOutbound(record.network, o.lookup),
        limits: o.limits,
        onLog: (line) => o.onAppLog?.(id, line),
      });
      let startupWake = wakeDetail.getStore();
      try {
        if (recovering && !firstTry) await check();
        // Use the index SQLite rebuilt on open, even for an empty log. A module can write and close its own
        // connection before that open, leaving only the main file as evidence.
        if (seenCommits.log !== undefined) {
          const { main, log, index } = commitsOf(boxDb);
          if (main !== seenCommits.main) {
            seenCommits.index = undefined;
          } else if (log === seenCommits.log && index?.change === 0) {
            seenCommits.index = index;
          }
        }
        const origins = [...originsOf(row.did)];
        // A box that ended on its own (a crash, a limit) says so with a SandboxError other than its handler's.
        const send = (r: Request, attachWake?: WakeDetail) =>
          box.fetch(r).catch((e: unknown) => {
            if (!(e instanceof SandboxError)) throw e;
            if (e.code === "handler-error") logBoxError(e, attachWake);
            else if (attachWake) onStop(e, attachWake);
            else live.dead = true;
            throw forCaller(e);
          });
        // Each wrapper attaches lazily. Order just those calls so a slow attach can't undo a later addition.
        let attaching: Promise<unknown> = Promise.resolve();
        let attached = false;
        const fetch = (r: Request) => {
          const call = r.headers.get("x-alto-call");
          if (call !== "attach") return send(r);
          // The constructor runs on attach. Another wake or a direct call can retry it in the same box.
          const next = async () => {
            const response = await send(r, attached ? undefined : wakeDetail.getStore());
            attached = true;
            return response;
          };
          const response = attaching.then(next, next);
          attaching = response;
          return response;
        };
        const attach = (origins: string[]) =>
          boxedLiveWorker(fetch, attachOf(record, row, owner.id, origins), { pieceMs: o.limits.callMs });
        const worker = attach(origins);
        const live: Live = { box, build: row.build, origins, attach, dead: false, updating, worker };
        // Pinboard rejects the attach first. By the time box.stopped resolves with the same error, the wake can be over.
        let reportedStop: SandboxError | undefined;
        const onStop = (e: SandboxError, detail = startupWake) => {
          live.dead = true;
          if (e.code === "stopped" || e === reportedStop) return;
          reportedStop = e;
          logBoxError(e, detail);
        };
        void wakeDetail.exit(() =>
          box.stopped.then((e) => {
            // A stream can write until the box exits. Intentional stops already check for those commits.
            if (current === live && !stopped && e.code !== "stopped") {
              sawCommits("when the box stopped");
            }
            onStop(e);
          }),
        );
        if (!row.ran) {
          noteData(db, o.store, row.build);
          finishUpgrade(row);
        } else if (row.ran !== row.build) {
          const version = from?.version ?? "";
          try {
            await worker.upgrade(version, record.version);
          } catch (e) {
            // Every call runs the update first, so there's no removing something, as the box says to. Nor is the box's
            // limit (updateRoom) the one the owner set.
            const why = STORAGE_FULL.test(messageOf(e)) ? `the update needs more room than this host gives it. Start altod with a higher --storage-mb (it's ${o.storageBytes / 1024 / 1024} now).` : messageOf(forCaller(e));
            throw new FileError("upgrade-failed", `This file's onUpgrade(${version}, ${record.version}) failed: ${why}`, 503);
          }
          noteData(db, o.store, row.build);
          db.exec("DELETE FROM update_room");
        }
        return live;
      } catch (e) {
        await box.stop();
        throw e;
      } finally {
        startupWake = undefined;
      }
    };

    const boxStopped = () => new FileError("box-stopped", "This file's box was stopping. Call it again.", 503);
    const file = () => {
      const row = o.store.file(id);
      if (!row) throw new FileError("no-actor", "This file was deleted.", 404);
      if (stopped) throw boxStopped();
      return row;
    };

    const stopForRestart = async () => {
      await current?.box.stop();
      current = undefined;
      // A new box rebuilds the index. Count writes from onUpgrade or after a response before that resets iChange.
      sawCommits("before restarting the box");
    };

    // Admit calls in turn but run them together. A build switch holds the turn until the old calls answer
    // (for fetch, at the headers), so no more can enter the old box while it drains.
    const withWorker = async <T>(run: (worker: BoxedLiveWorker) => Promise<T>): Promise<T> => {
      // A shell may have signed out while we were waiting to switch builds.
      wake?.();
      const worker = await inTurn(async () => {
        let row = file();
        while (current) {
          const origins = originsOf(row.did);
          const canKeep = !current.dead && !current.updating && current.origins.every((origin) => origins.has(origin));
          if (canKeep && current.build === row.build) {
            if (current.origins.length !== origins.size) {
              const updated = [...origins];
              current.worker = current.attach(updated);
              current.origins = updated;
            }
            break;
          }
          if (canKeep && calls > 0) {
            await new Promise<void>((resolve) => (wake = resolve));
            wake = undefined;
          } else {
            await stopForRestart();
          }
          row = file();
        }
        try {
          checkData(o, row, inUse);
        } catch (e) {
          // This instance and its box still have what was there open, and would write to that: the next call opens the file
          // anew.
          ctx.abort();
          throw e;
        }
        // An update can write before the first call reaches the box.
        if (openedReadOnly && canWrite()) reopenHostDb(row);
        if (!current) {
          // Own the box before recording the upgrade so a failed write leaves it available for retry and shutdown.
          current = await start(row);
          finishUpgrade(row);
          if (current.updating) {
            await stopForRestart();
            current = await start(row);
          }
          inUse.box = dataAt(boxDb);
          o.onStarted?.(id);
        }
        calls++;
        return current.worker;
      }).catch((e: unknown) => {
        if (e instanceof FileError) throw e;
        if (e instanceof LinkedBoxDatabase) {
          throw boxRefused(
            `${e.message} Stop altod and keep the current database in the box's folder as a regular file with a link count of one.`,
          );
        }
        // A filesystem error can come from any step before the box runs.
        const error =
          e instanceof SandboxError
            ? e
            : new SandboxError("start-failed", messageOf(e), { cause: e });
        logBoxError(error, wakeDetail.getStore());
        throw forCaller(error);
      });
      try {
        return await run(worker);
      } catch (e) {
        // The box can end within an answer too, past what send hears.
        throw forCaller(e);
      } finally {
        if (--calls === 0) wake?.();
      }
    };

    const stop = () => {
      // Deletion and shutdown interrupt a drain.
      stopped = true;
      wake?.();
      return inTurn(async () => {
        await current?.box.stop();
        await blobs.idle();
        sawCommits("when the file stopped");
        current = undefined;
      });
    };
    o.activeFiles.set(id, {
      async close() {
        await stop();
        closeDb();
        ctx.abort();
      },
    });
    ctx.onStop(() => stop().finally(() => o.activeFiles.delete(id)));

    // The legacy index is converted and stop() can now drain the sweep if the file is deleted as it opens.
    await blobs.retryTrashOnOpen();

    const app = new Hono();
    app.post("/control/rpc", async (c) => {
      const { method, args } = (await c.req.json()) as { method: string; args: unknown[] };
      try {
        const result = await withWorker((worker) => worker.rpc(method, args, callerOf(c.req.raw)));
        return c.json({ result: result === undefined ? null : result });
      } catch (e) {
        return answer(e, "rpc-error", 400);
      } finally {
        sawCommits("after an RPC");
      }
    });
    app.all("/app/*", async (c) => {
      const url = new URL(c.req.url);
      const path = url.pathname.slice("/app".length) || "/";
      const headers = new Headers(c.req.raw.headers);
      const agent = headers.get(AGENT_HEADER);
      for (const k of Array.from(headers.keys())) if (isPlatformHeader(k)) headers.delete(k);
      const caller = callerOf(c.req.raw);
      headers.set("x-alto-user", caller.user);
      headers.set("x-alto-roles", caller.roles.join(","));
      // An agent's call is its person's, marked as the cloud marks a CLI's, and named as a host of one's own names it
      // (runtime.ts caller()).
      if (agent) {
        headers.set("x-alto-via", "cli");
        headers.set("x-alto-agent", agent);
      }
      const method = c.req.method;
      const body = c.req.raw.body === null ? null : await c.req.arrayBuffer();
      const request = new Request(`${o.origin}${path}${url.search}`, { method, headers, body, redirect: "manual" });
      try {
        const res = await withWorker((worker) => worker.fetch(request));
        const response = appAnswer(res, method);
        if (response.body instanceof ReadableStream) {
          const live = current;
          finished(response.body, () => {
            if (stopped || current !== live) return;
            sawCommits("when the stream ended");
          });
        }
        return response;
      } catch (e) {
        return answer(e, "fetch-error", 500);
      } finally {
        // Check at the headers too. Writes after a stream ends, fails or is cancelled may wait for the next call or stop.
        sawCommits("after fetch()");
      }
    });
    const checkScheduleWrite = (scheduleId: string) => {
      // Only changing a page makes SQLite create its journal beside host.sqlite.
      const probe = (connection: DatabaseSync) => {
        connection.exec("BEGIN");
        try {
          const update = connection.prepare(
            "UPDATE schedules SET attempts = attempts + 1 WHERE id = ?",
          );
          return update.run(scheduleId).changes === 1;
        } finally {
          if (connection.isTransaction) connection.exec("ROLLBACK");
        }
      };
      try {
        return probe(db);
      } catch (e) {
        if ((e as { errcode?: number }).errcode !== SQLITE_READONLY) throw e;
      }
      const row = file();
      checkData(o, row, inUse);
      return reopenHostDb(row, probe);
    };
    function reopenHostDb(row: FileRow, probe?: (connection: DatabaseSync) => boolean) {
      const next = openHostDb(hostDb);
      try {
        checkData(o, row, inUse);
        setDeleteJournal(next);
        const pending = probe?.(next);
        db.close();
        db = next;
        openedReadOnly = false;
        return pending;
      } catch (e) {
        next.close();
        throw e;
      }
    }
    const checkWakeEdits = () => sawCommits("during a wake");
    app.post("/control/wake", async () => {
      let wakeToReport: number | undefined;
      try {
        // A box that can't start is the host's trouble, not a try of the app's: its schedules wait as they are.
        await withWorker(async () => {});
        const wokeAt = o.now();
        // A build switch between deliveries can fail before the next handler is called.
        const end = await schedules.run(
          async (...due) => {
            let admitted = false;
            try {
              const answer = await withWorker(async (worker) => {
                // The schedule may have been cancelled while waiting for the worker.
                if (!checkScheduleWrite(due[0])) return;
                admitted = true;
                // A wake can run several handlers. Each can commit even if it throws.
                return worker.scheduled(...due).finally(checkWakeEdits);
              });
              if (answer) return new NotReached(forCaller(answer.why));
              if (admitted) wakeToReport = wokeAt;
            } catch (e) {
              if (!admitted) return new NotReached(e);
              wakeToReport = wokeAt;
              throw e;
            }
          },
          () => !stopped,
        );
        // This instance ended under a handler, and altod may go on without it: a wake that failed is tried again (wakes.ts).
        if (end === "waiting") throw boxStopped();
        if (end instanceof NotReached) throw end.why;
        // Settling the file as its box started can have set the wake that run() takes as spent.
        schedules.forget();
        await schedules.arm();
        wakeToReport = wokeAt;
        return new Response(null, { status: 204 });
      } catch (e) {
        // wakes.ts wakes the file again on its own: a schedule or a cancel until then sets the wake whatever it was.
        schedules.forget();
        return answer(e, "wake-failed", 500);
      } finally {
        // Restarting the box lifts the retry delay. The wake gap still applies if saving the handler's result failed.
        if (wakeToReport !== undefined) o.onWoke(id, wakeToReport);
        checkWakeEdits();
      }
    });
    return app;
  };
}

function attachOf(record: Deployed, row: FileRow, owner: string, origins: string[]) {
  return {
    app: row.did,
    owner,
    version: record.version,
    instance: { className: row.className, name: row.id, owner },
    origins,
  };
}

/**
 * The app's answer without x-alto-* headers or Pinboard's refusal header: those are the platform's word, never an app's.
 * Nor does the app say where its answer ends on the connection: past a Content-Length too short, its text would pass for
 * the next answer there. As in the cloud, only HEAD's, which no body follows, keeps that header.
 */
function appAnswer(res: Response, method: string): Response {
  const headers = new Headers(res.headers);
  let changed = false;
  for (const k of Array.from(headers.keys())) {
    if (isPlatformHeader(k) || k === REFUSAL_HEADER || HOP.has(k) || (k === "content-length" && method !== "HEAD")) {
      headers.delete(k);
      changed = true;
    }
  }
  let body = res.body;
  if (method === "HEAD" && body) {
    // Hono drops the body without cancelling it, leaving the app's stream open in the box.
    void body.cancel().catch(() => {});
    body = null;
    changed = true;
  }
  if (!changed) return res;
  return new Response(body, { status: res.status, statusText: res.statusText, headers });
}

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * A box's error as a caller may hear it: Pinboard's own sentence, or the words of the error the app's constructor or
 * fetch() threw, as the cloud gives them. Its stack, which has this computer's paths, and the last lines the box printed,
 * about other calls too, are for altod's log (boxLog).
 */
function forCaller(e: unknown): unknown {
  if (!(e instanceof SandboxError)) return e;
  const { code, sentence, thrown, cause } = e;
  // Not the app's doing but this computer's (a folder, Node's own files), told with its paths.
  if (code === "invalid-options" || (code === "start-failed" && cause)) return new SandboxError(code, "altod couldn't start it, and altod's log says why.");
  if (!thrown) return new SandboxError(code, sentence);
  if (code === "handler-error") return new SandboxError(code, thrown.message);
  const { name, message } = thrown;
  return new SandboxError(code, `${sentence}: ${name ? `${name}: ` : ""}${message.split("\n")[0]}`);
}

/** A box's error for altod's log: whole, but for the lines the box printed, which are there already (onAppLog). */
export const boxLog = ({ message, sentence, lastLines }: SandboxError) => (lastLines ? sentence : message);

/** A write over the storage quota, which the app let through: it has the platform's code (the cloud's storage-full). */
const STORAGE_FULL = /^storage-full: (.*)/;

/** What the shell gets for a call that failed: the app's own error, the box's end, or the file's. */
function answer(e: unknown, appCode: string, appStatus: number): Response {
  if (e instanceof FileError) return Response.json({ error: e.code, message: e.message }, { status: e.status });
  if (e instanceof NoMethodError) return Response.json({ error: "no-method", message: e.message }, { status: 404 });
  if (e instanceof SandboxError && e.code !== "handler-error") {
    return Response.json({ error: `box-${e.code}`, message: `This file's box ended: ${e.message}` }, { status: 503, headers: { "retry-after": "1" } });
  }
  const message = messageOf(e);
  const full = STORAGE_FULL.exec(message);
  // Only the host's owner uses it, so they hear what else they can do.
  if (full) return Response.json({ error: "storage-full", message: `${full[1]} Or start altod with a higher --storage-mb.` }, { status: 507 });
  return Response.json({ error: appCode, message }, { status: appStatus });
}
