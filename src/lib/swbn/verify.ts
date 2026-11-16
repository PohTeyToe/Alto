// The check every bundle passes before this origin stores it, and again
// before it is served:
//   1. a valid integrity block (version 2b), every signature valid;
//   2. if the manifest has appos.did, it equals the webBundleId;
//   3. the webBundleId is a DID whose current keys include a signer, and
//      that signer is pinned here or endorsed by a pinned key (identity.ts);
//   4. label(DID) === this origin's label;
//   5. the manifest version is not lower than the highest this origin ran
//      (and, for an update, higher than the version stored now).
// The parent (appOS) only delivers bytes; it cannot skip any of this.
//
// Shared by the sandbox (boot page, service worker) and the cloud worker
// (cloud/), which runs these same checks before it stores or runs an app's
// backend. WebCrypto only, no IndexedDB.
import { checkIdentity, labelForId, type VerifiedIdentity } from "./identity";
import { isSigned, isWebBundle, parseSignedBundle, verifySignatures } from "./integrity";
import { compareVersions, parseVersion, readManifest, type ManifestInfo } from "./manifest";

export async function sha512Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-512", bytes as BufferSource);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export interface VerifiedBundle {
  /** The .wbn inside the signed bundle. */
  inner: Uint8Array;
  identity: VerifiedIdentity;
  /** SHA-512 of the inner .wbn, hex. */
  bundleHash: string;
  version: string;
  /** max(version, previous highest). */
  highest: string;
  /** The manifest, as read from the verified bundle. */
  manifest: ManifestInfo;
}

export class VerifyError extends Error {
  constructor(
    message: string,
    readonly code = "verify",
  ) {
    super(message);
  }
}

/** Checks 1, 2 and 4 on bytes alone. Returns the parts the rest needs. */
async function checkBytes(bytes: Uint8Array, label: string | undefined) {
  if (!isSigned(bytes)) {
    throw new VerifyError(
      isWebBundle(bytes)
        ? "This app is not signed. appOS runs only signed bundles (.swbn)."
        : "This is not an app bundle.",
    );
  }
  const signed = parseSignedBundle(bytes);
  const signers = await verifySignatures(signed);
  const manifest = readManifest(signed.bundle);
  if (manifest.did !== undefined && manifest.did !== signed.webBundleId) {
    throw new VerifyError(`The app's manifest says it is ${manifest.did}, but it is signed as ${signed.webBundleId}.`);
  }
  // The origin comes only from the verified webBundleId.
  if (!label || (await labelForId(signed.webBundleId).catch(() => "")) !== label) {
    throw new VerifyError(
      label
        ? `This bundle is signed as ${signed.webBundleId}, which does not run on this origin (${label}).`
        : "This origin does not belong to any app.",
    );
  }
  return { signed, signers, manifest, bundleHash: await sha512Hex(signed.bundle) };
}

export async function verifyBundle(
  bytes: Uint8Array,
  label: string | undefined,
  {
    previous,
    highest,
    takeover,
    newerThan,
    fetcher,
  }: {
    previous?: VerifiedIdentity;
    highest?: string;
    takeover?: boolean;
    /** An update: the version must be higher than this one. */
    newerThan?: string;
    fetcher?: (url: string) => Promise<Response>;
  } = {},
): Promise<VerifiedBundle> {
  const { signed, signers, manifest, bundleHash } = await checkBytes(bytes, label);
  const version = manifest.version ?? "0";
  const parsedVersion = parseVersion(version);
  if (!parsedVersion) throw new VerifyError(`The manifest version "${version}" is not like 1.2.3.`);
  const top = highest ? parseVersion(highest) : undefined;
  if (top && compareVersions(parsedVersion, top) < 0) {
    throw new VerifyError(
      `This is version ${version}, older than ${highest}, which already ran here. Downgrades are refused.`,
      "rollback",
    );
  }
  const floor = newerThan ? parseVersion(newerThan) : undefined;
  if (floor && compareVersions(parsedVersion, floor) <= 0) {
    throw new VerifyError(`This is version ${version}, not newer than ${newerThan}, which is installed.`, "not-newer");
  }
  // Every update resolves the DID again, so removed keys stop working.
  const identity = await checkIdentity(signed.webBundleId, signers, label, { previous, takeover, fetcher });
  return {
    inner: signed.bundle,
    identity,
    bundleHash,
    version,
    highest: top && compareVersions(parsedVersion, top) <= 0 ? highest! : version,
    manifest,
  };
}

/**
 * Re-checks a stored .swbn before it is served: signatures, the SHA-512 it
 * is stored under, appos.did and the label. (The DID's keys are re-checked
 * separately, on a timer, because that needs the network.)
 */
export async function verifyStored(
  swbn: Uint8Array | undefined,
  bundleHash: string,
  label: string | undefined,
  identity: VerifiedIdentity,
): Promise<void> {
  if (!swbn) throw new VerifyError("The stored app is missing its signed bundle.");
  const { signed, signers, bundleHash: actual } = await checkBytes(swbn, label);
  if (actual !== bundleHash) throw new VerifyError("The stored app does not match the hash it was stored under.");
  if (signed.webBundleId !== identity.id || !signers.some((s) => identity.pinnedKeys.includes(s))) {
    throw new VerifyError("The stored app no longer matches its verified identity.");
  }
}

/** What the parent is told about a verified app. */
export function identitySummary(identity: VerifiedIdentity) {
  const { id, method, keysChanged, sources, offline, verifiedAt, signers } = identity;
  return { id, method, keysChanged, sources, offline: offline ?? false, verifiedAt, signers };
}
