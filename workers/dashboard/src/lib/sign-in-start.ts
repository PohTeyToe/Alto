// Where an app's sign-in may send the tab (sandbox.ts, appos:sign-in-redirect): the start of host-owned sign-in.
import { fileHost } from "../../../../packages/appos/src/dbat.ts";

/**
 * A shell origin whose cloud signs apps in at another of its origins: alto-os.com's cloud is the workers.dev one's, and
 * its /dbcr/<DID>/callback is the redirect URI app owners registered with providers (workers/cloud/app-runner.ts), so a
 * cloud file's sign-in starts there too (its flow cookie is that host's) and comes back here.
 */
const SIGN_IN_HOME: Record<string, string> = { "https://alto-os.com": "https://appos.assistant-ui.workers.dev" };

/**
 * The start of a sign-in for the app `did`'s file by the host that holds it, the only place an app's sign-in may send
 * the tab (DBCR is host-only: no relay, no other origin): /dbcr/<DID>/start?flow=… on the origin of the file's own host
 * (fileHost, from the file's id, never from the app: the shell's own, `shell`, for a cloud file, one on this device, or
 * none), or SIGN_IN_HOME's. That host's /dbcr/<DID>/callback is where the provider's code comes back.
 */
export function hostSignIn(raw: unknown, did: string, actor: string | undefined, shell: string): URL | undefined {
  const url = typeof raw === "string" && raw.length <= 8192 ? URL.parse(raw) : null;
  if (!url || url.username || url.password) return undefined;
  const host = fileHost(actor, shell);
  if (url.origin !== host && !(host === shell && url.origin === SIGN_IN_HOME[shell])) return undefined;
  if (url.pathname !== `/dbcr/${did}/start` || url.hash || [...url.searchParams.keys()].join() !== "flow") return undefined;
  return url;
}
