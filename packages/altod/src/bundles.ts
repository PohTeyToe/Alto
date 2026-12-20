// The builds altod keeps: a signed bundle (.wbn) the shell sends, checked as the cloud checks a deploy (the kit's
// verifyDeploy: signatures, the DID's keys, no downgrade, the actor module), with its LiveWorker module kept beside it.
// altod runs only code a kept build carries.
import { randomBytes } from "node:crypto";
import { lstatSync, openAsBlob, statSync } from "node:fs";
import { link, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { checkedGet, systemLookup, type Lookup } from "./egress.ts";
import {
  BUNDLE_HASH,
  DeployError,
  MAX_BUNDLE_BYTES,
  fetchDidDocument,
  releaseLess,
  releaseOf,
  verifyDeploy,
  verifyStoredBundle,
} from "./kit.ts";
import type { BuildRow, Store } from "./store.ts";

export const bundlePath = (dataDir: string, hash: string) => join(dataDir, "builds", `${hash}.wbn`);
export const codePath = (dataDir: string, hash: string) => join(dataDir, "builds", `${hash}.js`);

const onDisk = (path: string) => statSync(path, { throwIfNoEntry: false })?.isFile() ?? false;

type BundleStore = { store: Store; dataDir: string };

function storedBuild(store: Store, hash: string) {
  return BUNDLE_HASH.test(hash) ? store.build(hash) : undefined;
}

/**
 * A kept build altod can run: its row and both its files. One whose files are gone (a partial restore) counts as not
 * kept, so the host answers bundle-unknown and the shell sends the build again, which restores them (keepBundle).
 */
export async function keptBuild(o: BundleStore, hash: string): Promise<BuildRow | undefined> {
  const build = storedBuild(o.store, hash);
  if (!build || !onDisk(codePath(o.dataDir, hash))) return;
  if (onDisk(bundlePath(o.dataDir, hash)) || (await recoverBundle(o.dataDir, build))) return build;
}

/** A new device may need the signed bundle itself to resend a build whose extracted module is gone. */
export async function bundleForDownload(o: BundleStore, hash: string): Promise<Blob | undefined> {
  const build = storedBuild(o.store, hash);
  if (!build) return;
  const bundle = bundlePath(o.dataDir, hash);
  if (onDisk(codePath(o.dataDir, hash)) && onDisk(bundle)) return openAsBlob(bundle);
  const bytes = await recoverBundle(o.dataDir, build);
  if (bytes) return new Blob([bytes]);
}

async function recoverBundle(dataDir: string, { hash, record, did }: BuildRow) {
  if (record.bundleHash !== hash || record.did !== did || record.identity?.id !== did) return;

  // Earlier hosts kept today's signed bundles under .swbn too.
  const bundle = bundlePath(dataDir, hash);
  const current = lstatSync(bundle, { throwIfNoEntry: false });
  const source = current ? bundle : join(dataDir, "builds", `${hash}.swbn`);
  const file = current ?? lstatSync(source, { throwIfNoEntry: false });
  if (!file?.isFile() || file.size > MAX_BUNDLE_BYTES) return;
  const bytes = await readFile(source);
  try {
    if ((await verifyStoredBundle(bytes, record.identity)) !== hash) return;
  } catch {
    // A damaged backup still needs the shell's resend.
    return;
  }
  if (current) return bytes;

  // Publish exactly the bytes checked, without replacing a concurrent recovery or upload.
  const tmp = `${bundle}.${randomBytes(8).toString("hex")}.tmp`;
  try {
    await writeFile(tmp, bytes, { mode: 0o600 });
    await link(tmp, bundle);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
  } finally {
    await rm(tmp, { force: true });
  }
  return onDisk(bundle) ? bytes : undefined;
}

/** The newest of an app's kept builds, by release. */
export function newest(builds: BuildRow[]): BuildRow | undefined {
  let best: BuildRow | undefined;
  for (const b of builds) if (!best || releaseLess(releaseOf(best.record), releaseOf(b.record))) best = b;
  return best;
}

export async function keepBundle(
  o: { store: Store; dataDir: string; now: number; lookup?: Lookup },
  did: string,
  hash: string,
  bytes: Uint8Array,
): Promise<BuildRow> {
  const kept = o.store.build(hash);
  if (kept && kept.did !== did) throw new DeployError("That bundle is another app's.", "wrong-app", 422);
  const bundle = bundlePath(o.dataDir, hash);
  const module = codePath(o.dataDir, hash);
  const hasBundle = kept && onDisk(bundle);
  const hasModule = kept && onDisk(module);
  if (hasBundle && hasModule) return kept;

  // A repair verifies the release already kept at this hash, even if the host has since kept a newer one.
  const previous = kept ?? newest(o.store.builds(did));
  const lookup = o.lookup ?? systemLookup;
  const { record, code, bundle: signed } = await verifyDeploy(bytes, previous?.record, {
    now: o.now,
    // A did:web app's DID document (asked as /__alto/did?id=<did>), fetched from its publisher at a public address only.
    fetcher: (url) =>
      fetchDidDocument(new URL(url, "https://did.invalid"), (href, init) =>
        checkedGet(new URL(href), lookup, { signal: init?.signal ?? null, headers: init?.headers ?? {} }),
      ),
  });
  if (record.bundleHash !== hash) throw new DeployError(`That bundle's hash is ${record.bundleHash}, not the ${hash} it was sent as.`, "hash-mismatch", 422);
  if (record.did !== did) throw new DeployError(`That bundle is ${record.did}, not ${did}, the app this request is for.`, "wrong-app", 422);
  if (!record.backend) throw new DeployError("That app has no LiveWorkers (alto.actors), so it has nothing to run here.", "no-backend", 422);
  await mkdir(join(o.dataDir, "builds"), { recursive: true });
  if (!hasBundle) await writeAtomic(bundle, signed);
  if (!hasModule) await writeAtomic(module, code);
  if (kept) return kept;
  const row = { hash, did, record, kept: o.now };
  o.store.keepBuild(row);
  return row;
}

async function writeAtomic(path: string, data: Uint8Array | string) {
  // A name of its own: two shells sending the same build at once each write their own copy, and either rename wins.
  const tmp = `${path}.${randomBytes(8).toString("hex")}.tmp`;
  try {
    await writeFile(tmp, data, { mode: 0o600 });
    await rename(tmp, path);
  } finally {
    await rm(tmp, { force: true });
  }
}
