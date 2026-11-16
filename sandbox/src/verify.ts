// The check every bundle passes before this origin stores it: a valid
// integrity block, every signature valid, the manifest's DID "id" (if any)
// equal to the webBundleId, a DID whose keys signed it, and
// label(DID) === this origin's label. The parent (appOS) only
// delivers bytes; it cannot skip any of this.
import {
  checkIdentity,
  type VerifiedIdentity,
} from "../../src/lib/swbn/identity";
import { isSigned, isWebBundle, parseSignedBundle, verifySignatures } from "../../src/lib/swbn/integrity";
import { manifestDid } from "../../src/lib/swbn/manifest";

export interface VerifiedBundle {
  /** The .wbn inside the signed bundle. */
  inner: Uint8Array;
  identity: VerifiedIdentity;
}

export async function verifyBundle(
  bytes: Uint8Array,
  label: string | undefined,
  previous?: VerifiedIdentity,
  fetcher?: (url: string) => Promise<Response>,
): Promise<VerifiedBundle> {
  if (!isSigned(bytes)) {
    throw new Error(
      isWebBundle(bytes)
        ? "This app is not signed. appOS runs only signed bundles (.swbn)."
        : "This is not an app bundle.",
    );
  }
  const signed = parseSignedBundle(bytes);
  const signers = await verifySignatures(signed);
  const declared = manifestDid(signed.bundle);
  if (declared !== undefined && declared !== signed.webBundleId) {
    throw new Error(`The app's manifest says it is ${declared}, but it is signed as ${signed.webBundleId}.`);
  }
  const identity = await checkIdentity(signed.webBundleId, signers, label, { previous, fetcher });
  return { inner: signed.bundle, identity };
}

/** What the parent is told about a verified app. */
export function identitySummary(identity: VerifiedIdentity) {
  const { id, method, keysChanged, sources, offline, verifiedAt, signers } = identity;
  return { id, method, keysChanged, sources, offline: offline ?? false, verifiedAt, signers };
}
