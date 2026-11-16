// The check every bundle passes before this origin stores it: a valid
// integrity block, every signature valid, and an id that belongs on this
// origin and is signed by a key allowed to sign it. The parent (appOS) only
// delivers bytes; it cannot skip any of this.
import {
  checkIdentity,
  type VerifiedIdentity,
} from "../../src/lib/swbn/identity";
import { isSigned, isWebBundle, parseSignedBundle, verifySignatures } from "../../src/lib/swbn/integrity";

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
  const identity = await checkIdentity(signed.webBundleId, signers, label, { previous, fetcher });
  return { inner: signed.bundle, identity };
}

/** What the parent is told about a verified app. */
export function identitySummary(identity: VerifiedIdentity) {
  const { id, method, keysChanged, sources, offline, verifiedAt, signers } = identity;
  return { id, method, keysChanged, sources, offline: offline ?? false, verifiedAt, signers };
}
