import { type InstalledApp } from "../records/model";
import { addedHosts, hostsText } from "../../../../../packages/app-bundle/src/swbn/network";
import { bytesHash } from "../../../../../packages/app-bundle/src/swbn/verify";
import { isSigned, parseSignedBundle, type SignedBundle } from "../../../../../packages/app-bundle/src/swbn/integrity";
import { pinRefuses } from "../install/app-source";
import { readManifest, type ManifestInfo } from "../../../../../packages/app-bundle/src/swbn/manifest";
import { compareReleases, releaseLabel, type Release } from "../../../../../packages/app-bundle/src/swbn/release";
import { UpdateError, type UpdateEntry } from "../../../../../packages/app-bundle/src/swbn/updates";
import { appManifest } from "../bundles/manifest";
import { releaseOf, type Held } from "./feed";

/** A newer build that may reach hosts the installed one may not: held for the person's OK (askHeld). */
export class NetworkHeld extends UpdateError {
  constructor(readonly held: Held) {
    super(`${releaseLabel(held)} wants to reach ${hostsText(held.hosts)}: it waits for your OK.`);
  }
}

/** Whether the person allowed this very build, by its hash, to reach more hosts than the installed one (askHeld). */
export function allowedBuild(app: Pick<InstalledApp, "updates">, hash: string): boolean {
  const held = app.updates?.held;
  return !!held?.allowed && held.hash === hash;
}

/**
 * The checks every update makes of a build it found, before its signatures (stage, readHosted): signed as this app,
 * the hash and release its feed entry named (when it came from one), and newer than the installed build. Last, one
 * whose alto.network adds hosts throws NetworkHeld (`via`: where it is installed from once allowed), unless the
 * person allowed this very build.
 */
export function checkUpdate(
  found: { did: string; hash: string; release: Release & { version: string }; network: ManifestInfo["network"]; signed: Pick<SignedBundle, "signatures"> },
  app: InstalledApp,
  via: Pick<Held, "from" | "src">,
  entry?: UpdateEntry,
) {
  if (found.did !== app.bundleId) throw new UpdateError("This update is signed by a different publisher, so Alto didn't install it.");
  // A pinned app takes only its key's builds (src/apps/install/app-source.ts).
  const refused = pinRefuses(app, found.signed);
  if (refused) throw new UpdateError(refused);
  if (entry?.hash && entry.hash !== found.hash) throw new UpdateError("The update does not match the published hash.");
  if (entry && (found.release.version !== entry.version || found.release.build !== entry.build)) {
    throw new UpdateError(`The update manifest says ${releaseLabel(entry)}, but the bundle is ${releaseLabel(found.release)}.`);
  }
  if (compareReleases(found.release, releaseOf(app)) <= 0) {
    throw new UpdateError(`${releaseLabel(found.release)} is not newer than ${releaseLabel(releaseOf(app))}.`);
  }
  const hosts = addedHosts(appManifest(app).network, found.network);
  if (hosts.length && !allowedBuild(app, found.hash)) throw new NetworkHeld({ ...found.release, hash: found.hash, hosts, ...via });
}

/** A whole bundle's checks that need no sandbox (checkUpdate). */
export async function checkBundle(bytes: Uint8Array, app: InstalledApp, via: Pick<Held, "from" | "src">, entry?: UpdateEntry) {
  if (!isSigned(bytes)) throw new UpdateError(entry ? `${entry.src} is not a signed bundle.` : "Not a signed bundle.");
  const signed = parseSignedBundle(bytes);
  const manifest = readManifest(signed.bundle);
  // Its signatures and who made them are checked in stage(), before the sandbox sees it.
  checkUpdate({ did: signed.did, hash: await bytesHash(bytes), release: releaseOf(manifest), network: manifest.network, signed }, app, via, entry);
}
