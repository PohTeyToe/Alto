/// <reference lib="webworker" />
import { OPEN_PATH, RESERVED_PREFIX } from "../config";
import { clearBundle, forgetRangeHash, raiseFloor, readOriginMeta, writeIdentity, type OriginMeta, type RangeMeta } from "../store";
import { verifyStoredHead } from "../../../../packages/app-bundle/src/swbn/verify";
import { BundleRangeError, HttpRangeSource, RangeBundle, type RangeSource } from "../../../../packages/app-bundle/src/swbn/range";
import { bundleBatch, cacheStorageBytes, checkedBundleUrl, keepOnly, migrateRangeCache } from "../range";
import { canOpenCached, checkIdentity, IdentityError, KEYS_RECHECK_MS } from "../../../../packages/app-bundle/src/swbn/identity";
import { keepFloor } from "../floor";
import { getDb, LABEL, labelFor } from "./origin";

declare const self: ServiceWorkerGlobalScope;

// --- Range-loaded bundles (packages/app-bundle/src/swbn/range.ts): a signed bundle at a URL,
// read a file at a time. The host is never trusted: the head was verified
// like an install (boot.ts), its signatures are checked again here, and every
// byte is checked against the signed head before the page gets it.

/**
 * One reader per bundle URL and head, so a host without Range support is read whole once. The reader must not
 * outlive its head: it keeps such a host's whole file, and a new version published at the same URL has other bytes.
 */
const sources = new Map<string, { hash: string; source: HttpRangeSource }>();
export function sourceFor(url: string, hash: string): HttpRangeSource {
  let held = sources.get(url);
  if (held?.hash !== hash) sources.set(url, (held = { hash, source: new HttpRangeSource(url) }));
  return held.source;
}

/**
 * A bundle's reads, telling this origin's pages (inject.ts, then the shell) when its host no longer has the build: the
 * shell moves the app to its feed's newest (workers/dashboard/src/runtime/sandbox/sandbox.ts), as an open session two builds behind needs.
 */
function tellingGone(source: RangeSource): RangeSource {
  return {
    read: (start, end) =>
      source.read(start, end).catch(async (error: unknown) => {
        if (error instanceof BundleRangeError && error.code === "gone") {
          for (const client of await self.clients.matchAll({ type: "window" })) client.postMessage({ type: "alto:gone" });
        }
        throw error;
      }),
  };
}

/**
 * RangeSource for signed bundles installed whole (url === ""): every file is in ByteCache. A miss
 * (the app cleared its caches, or the browser stopped keeping them: range.ts keeping) makes the next open ask the parent
 * for the bundle again (forgetRangeHash), and read it from the cache as it is then.
 */
const localOnlySource = (hash: string): RangeSource => ({
  read: async () => {
    if (ranged?.hash === hash) ranged = undefined;
    await forgetRangeHash(await getDb(), hash).catch(() => {});
    throw new BundleRangeError("This app's cached files are missing. Open it again to reinstall.", "missing");
  },
});

let rechecking: Promise<void> | undefined;
/**
 * Offline-first DID key-revocation re-check: runs in event.waitUntil on navigations so opening an app never waits on
 * did.json (both direct opens and boot.html opens). Offline or slow answers keep the cached copy; a DID document that
 * no longer lists the signing key drops the stored bundle for the next open.
 */
function maybeRecheck(checked: RangeMeta, waitUntil: (p: Promise<unknown>) => void) {
  const { identity } = checked;
  if (rechecking || identity.method === "key" || !self.navigator.onLine) return;
  const age = Date.now() - identity.verifiedAt;
  if (age >= 0 && age < KEYS_RECHECK_MS) return;
  // The build it serves: rangeApp has just set `ranged` to this record's. One without alto.build is build 0.
  const build = ranged?.hash === checked.hash ? (ranged.bundle.head.list.build ?? 0) : undefined;
  const job = (async () => {
    const database = await getDb();
    if (!(await labelFor(identity.id, await readOriginMeta(database)))) return;
    // Stops the copies still on screen once the stored build goes. Never interrupts a boot or a new build.
    const stop = async () => {
      ranged = null;
      const pages = await self.clients.matchAll({ type: "window" });
      if ((await readOriginMeta(database)).range) return;
      await Promise.allSettled(pages.filter((p) => !new URL(p.url).pathname.startsWith(RESERVED_PREFIX)).map((p) => p.navigate(OPEN_PATH)));
    };
    try {
      const next = await checkIdentity(identity.id, identity.signers);
      // A floor the DID document raised (identity.ts buildFloorFromDidDocument), kept in the copy's own record as the
      // boot page keeps it (floor.ts keepFloor): a running build below it stops until the app updates.
      await keepFloor((f) => raiseFloor(database, f), next, build === undefined ? undefined : { build });
      await writeIdentity(database, checked, next);
    } catch (error) {
      // A confirmed removal stops it too.
      const stops = error instanceof IdentityError || (error as { code?: unknown } | null)?.code === "below-floor";
      if (stops && (await clearBundle(database, checked))) await stop();
    }
  })()
    .catch(() => {})
    .finally(() => {
      rechecking = undefined;
    });
  rechecking = job;
  waitUntil(job);
}

export let ranged: { hash: string; url: string; bundle: RangeBundle } | null | undefined;
/**
 * The signed bundle this origin holds (URL-hosted or installed whole), its stored head checked again
 * (signatures, label, identity). Read again on every navigation, so a new
 * version the boot page stored is picked up by the next page.
 */
export async function rangeApp(
  database: IDBDatabase,
  navigate: boolean,
  origin: OriginMeta,
  waitUntil?: (p: Promise<unknown>) => void,
): Promise<RangeBundle | undefined> {
  if (ranged !== undefined && !navigate) return ranged?.bundle;
  const meta = origin.range;
  if (!meta || !LABEL) {
    ranged = null;
    return undefined;
  }
  // The deadline gates opens. A page already running can still read its verified files after this worker restarts.
  if (navigate && !canOpenCached(meta.identity.id, meta.identity)) return undefined;
  // The same build opened from another address (or installed whole since) reads from where it is now.
  if (ranged?.hash === meta.hash && ranged.url === meta.url && ranged.bundle.head.signed.did === meta.identity.id) {
    if (navigate && waitUntil) maybeRecheck(meta, waitUntil);
    return ranged.bundle;
  }
  try {
    if (!(await labelFor(meta.identity.id, origin))) throw new Error(`${meta.identity.id} does not run on this origin.`);
    const head = await verifyStoredHead(meta.block, meta.identity);
    const source = meta.url ? tellingGone(sourceFor(checkedBundleUrl(meta.url), meta.hash)) : localOnlySource(meta.hash);
    await migrateRangeCache().catch(() => {});
    const bundle = new RangeBundle(source, head, cacheStorageBytes(), meta.url ? bundleBatch(checkedBundleUrl(meta.url)) : undefined);
    ranged = { hash: meta.hash, url: meta.url, bundle };
    void keepOnly(head).catch(() => {});
    if (navigate && waitUntil) maybeRecheck(meta, waitUntil);
  } catch (error) {
    console.error("[alto] stored range head failed verification", error);
    ranged = null;
  }
  return ranged?.bundle;
}
