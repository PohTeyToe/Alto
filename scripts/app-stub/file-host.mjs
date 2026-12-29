import { DatabaseSync } from "node:sqlite";
import { durableCtx, durableStorage } from "../../packages/host-kit/durable-sql.ts";
import { Blobs, BlobError, memoryBlobObjects } from "../../workers/cloud/files/storage/blobs.ts";
import { Schedules } from "../../workers/cloud/runtime/schedules/schedules.ts";

const asCloud = (f) => async (...args) => {
  try {
    return await f(...args);
  } catch (e) {
    throw e instanceof BlobError ? new Error(`${e.code}: ${e.message}`) : e;
  }
};

/** One file's blobs and schedules, each file's its own as in the cloud. */
const hostOf = (blobs, schedules) => ({
  schedule: (at, data, options) => schedules.schedule(at, data, options),
  cancelSchedule: (id) => schedules.cancel(id),
  blobPut: asCloud((key, bytes, options) => blobs.put(key, new Uint8Array(bytes), options)),
  blobHead: async (key) => blobs.head(key),
  blobPart: async (key, n) => (await blobs.part(key, n))?.slice().buffer ?? null,
  blobDelete: asCloud((key) => blobs.delete(key)),
  blobList: async (options) => blobs.list(options ?? {}),
});

export function fileHost(LiveWorker, env) {
  const storage = durableStorage(new DatabaseSync(":memory:"));
  const worker = new LiveWorker(durableCtx(storage), { ...env });
  // What the cloud's runner keeps of a file in its own database, apart from the app's.
  const db = new DatabaseSync(":memory:");
  const hostStorage = durableStorage(db);
  const exec = (sql, ...params) => db.prepare(sql).all(...params);
  const blobs = new Blobs({ exec, objects: memoryBlobObjects(), atomic: hostStorage.transactionSync });
  const schedules = new Schedules({ exec, atomic: hostStorage.transactionSync, setAlarm: () => {} });
  return { storage, worker, blobs, host: hostOf(blobs, schedules) };
}
