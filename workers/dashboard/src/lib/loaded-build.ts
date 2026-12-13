// Which build a boot page's appos:loaded may stand for (src/lib/sandbox.ts). The boot page shares the app's origin,
// whose code can answer in its place, so the shell checks the answer against what it knows itself: the build it holds,
// or for a bundle that follows its URL and says it moved, the head the shell reads at that URL.
import { BundleRangeError } from "./swbn/range";

/** What the boot page said it opened. */
export interface LoadedClaim {
  hash?: unknown;
  bundleHash?: unknown;
}

/** The head the shell read at the app's URL, as far as this check needs it (hosted.ts HostedRead). */
export interface ReadHead {
  did: string;
  /** SHA-512 of its .wbn. */
  hash: string;
  /** "range:" and the SHA-256 of its integrity block. */
  rangeHash: string;
}

export type LoadedCheck<R> =
  /** The build the shell holds, or `read`, the one it read at the app's URL. */
  | { status: "ok"; hash: string; bundleHash?: string; read?: R }
  /** Another build than the shell holds or reads: a failed boot. */
  | { status: "mismatch" }
  /** The URL couldn't be read (offline, the host down): nothing is confirmed, nor refused. */
  | { status: "unconfirmed"; error: unknown };

/** A read that failed on the way (no answer, a 5xx, a timeout, the publisher's DID unreachable), not a head that was read and didn't check out. */
export function isNetworkError(error: unknown): boolean {
  if (error instanceof BundleRangeError) return error.code === "fetch";
  if ((error as { code?: unknown } | null)?.code === "publisher-unavailable") return true;
  const name = (error as { name?: unknown } | null)?.name;
  return error instanceof TypeError || name === "AbortError" || name === "TimeoutError" || name === "NetworkError";
}

/**
 * Checks a boot page's claim. `held`: the build the shell asked for (its hash and SHA-512). `follows`: the app follows
 * its URL, so a moved build is read there (`read`, which checks the head as an install does: its signatures and a
 * signer among the keys its DID lists now; the pinned keys are confirmTrust's to check, so an accepted key change or
 * the publisher's rotation passes). A read that fails on the way, or takes over `timeoutMs`, is tried once more
 * after `retryMs`.
 */
export async function checkLoadedBuild<R extends ReadHead>(
  claim: LoadedClaim,
  held: { hash?: string; bundleHash?: string },
  follows: { did: string; read: () => Promise<R> } | undefined,
  retryMs = 2000,
  timeoutMs = 10_000,
): Promise<LoadedCheck<R>> {
  if (held.hash && claim.hash === held.hash && claim.bundleHash === held.bundleHash) return { status: "ok", hash: held.hash, bundleHash: held.bundleHash };
  if (!follows || typeof claim.hash !== "string" || typeof claim.bundleHash !== "string") return { status: "mismatch" };
  // A read that hangs counts as one that failed on the way: the frame stays hidden while it runs.
  const once = () =>
    Promise.race([
      follows.read(),
      new Promise<never>((_, reject) => setTimeout(() => reject(Object.assign(new Error("The app's URL took too long to answer."), { name: "TimeoutError" })), timeoutMs)),
    ]);
  let read: R;
  try {
    read = await once().catch(async (error: unknown) => {
      if (!isNetworkError(error)) throw error;
      await new Promise((r) => setTimeout(r, retryMs));
      return once();
    });
  } catch (error) {
    if (isNetworkError(error)) return { status: "unconfirmed", error };
    return { status: "mismatch" };
  }
  if (read.did !== follows.did || read.rangeHash !== claim.hash || read.hash !== claim.bundleHash) return { status: "mismatch" };
  return { status: "ok", hash: read.rangeHash, bundleHash: read.hash, read };
}
