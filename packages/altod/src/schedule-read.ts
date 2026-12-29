import { accessSync, constants, lstatSync } from "node:fs";
import { dirname } from "node:path";
import { MIN_PAGE_BYTES, SQLITE_BUSY, SQLITE_CANTOPEN, diskFull, isWalDatabase, openingFailed, rollsBack, walSidecars } from "./store.ts";
import type { NotWoken } from "./wakes.ts";

const SQLITE_LOCKED = 6;
const SQLITE_READONLY_ROLLBACK = 776;
const SQLITE_READONLY_DIRECTORY = 1544;
const SQLITE_IOERR_DELETE = 2570;

type ReadFailure = { kind: "restore"; why: string } | { kind: "timer" | "call"; retry: NotWoken };

export function scheduleReadFailure(error: unknown): ReadFailure {
  const why = `could not read its schedules: ${error instanceof Error ? error.message : String(error)}`;
  const { code, errcode } = (error ?? {}) as { code?: string; errcode?: number };
  if (code === "EACCES" || code === "EPERM") return { kind: "call", retry: { why, busy: false, retryOnCall: true } };
  // The low byte of an extended SQLite result is its primary code.
  const primary = (errcode ?? 0) & 0xff;
  if (primary === SQLITE_BUSY || primary === SQLITE_LOCKED)
    return { kind: "timer", retry: { why, busy: false } };
  // File startup only queues "timer" failures. A call may find free space before the timer fires.
  if (error != null && diskFull(error))
    return { kind: "timer", retry: { why, busy: false, retryOnCall: true } };
  return { kind: "restore", why };
}

/** Check WAL permissions and report whether even a read needs to create a sidecar. */
function checkWalAccess(path: string, code: number): boolean {
  const sidecars = walSidecars(path);
  if (!sidecars) return false;
  const { wal, shm, missing } = sidecars;
  if (code === SQLITE_CANTOPEN && wal) {
    accessSync(`${path}-wal`, constants.R_OK);
    if (shm) accessSync(`${path}-shm`, constants.R_OK);
    else accessSync(dirname(path), constants.W_OK);
  } else if (code === SQLITE_READONLY_DIRECTORY && !wal) {
    accessSync(dirname(path), constants.W_OK);
  }
  return missing;
}

/** SQLite gets the first read even with an empty journal. Only a denied operation merits a permission retry. */
export function scheduleOpenError(path: string, error: unknown) {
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
