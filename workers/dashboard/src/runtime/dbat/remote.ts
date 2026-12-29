import { brokerHello as hostBrokerHello, brokerNamed, unstable_dbatBroker, type DbatBroker as HostBroker } from "../../../../../packages/host/src/dbat";
import { fileHost, onShellHost } from "../../../../../packages/sdk/src/dbat";
import { clientMetadata } from "../../../client-metadata";
import { REMOTE_BROKER_PATH } from "../../lib/broker-path";
import { shellBroker } from "./shell";

/** The brokers of other hosts framed here, by the host's origin. */
export const remote = new Map<string, HostBroker>();

/**
 * Where an app finds the broker of the host its file is on (`actor`, the LiveWorker it opened): this host's for a
 * cloud file, one on this device or none (shellBroker); else the file's own host's, framed here the first time and
 * waited on for at most a few seconds. No `dbat` when that host has none. `quiet`: only a broker that hands out tokens
 * already, as one framed now may want the person first (AllowSheet).
 */
export async function brokerHelloFor(actor: string | undefined, quiet = false): Promise<{ dbat?: { frame: string; host: string }; signedOut?: boolean }> {
  if (onShellHost(actor)) return shellBroker();
  const host = fileHost(actor, location.origin);
  if (!host || missedLately(host) || (retryAfter.get(host) ?? 0) > Date.now()) return {};
  if (quiet && remoteWord.get(host) !== "ready") return {};
  const broker = remote.get(host) ?? frameRemote(host);
  if (!broker) return {};
  const hello = await hostBrokerHello(broker);
  if (remote.get(host) !== broker) return {};
  if (!hello) {
    // Still loading (its metadata or its page): kept, so a late load serves the next ask. A host that said it has no
    // broker isn't asked again for a while, in any window; one that gave no answer (offline, 5xx), or whose broker
    // never loaded, after a minute.
    const named = await Promise.race([brokerNamed(broker), new Promise<"pending">((done) => setTimeout(() => done("pending"), 0))]);
    // One still not loaded after a while loaded broken: dropped, and tried again after the retry wait.
    const stale = Date.now() - (framedAt.get(broker) ?? 0) > STALE_MS;
    if (remote.get(host) === broker && (named === false || named === undefined || stale)) {
      broker.destroy();
      remote.delete(host);
      if (named === false) noteMiss(host);
      else retryAfter.set(host, Date.now() + RETRY_MS);
    }
  }
  return hello ? { dbat: hello } : {};
}

/** What each remote broker last said: ready, or that the person must sign in there or let this shell in first. */
export type BrokerWord = "ready" | "login_required" | "consent_required";
export const remoteWord = new Map<string, BrokerWord>();
/** Waiting for a broker framed again (reachHost) to say how it went. */
export const wordWaiters = new Map<string, (word: BrokerWord) => void>();

/** A host whose broker waits for its Allow tap (storage access): AllowSheet shows it. */
export let allowing: { host: string } | undefined;
export const allowListeners = new Set<() => void>();
export function allowNeeded(host: string, on: boolean): void {
  if (on) allowing = { host };
  else if (allowing?.host === host) allowing = undefined;
  else return;
  allowListeners.forEach((f) => f());
}

/** Frames the broker of `host` here, keeping what it says (connectHost reads it). */
export function frameRemote(host: string): HostBroker | undefined {
  const me = clientMetadata(location.origin);
  const said = (word: BrokerWord) => {
    remoteWord.set(host, word);
    wordWaiters.get(host)?.(word);
    wordWaiters.delete(host);
  };
  try {
    const broker = unstable_dbatBroker({ host, clientId: me.client_id, redirectUri: me.redirect_uris[0]!, framePath: REMOTE_BROKER_PATH, onReady: () => said("ready"), onSignInRequired: said, onAllowNeeded: (on) => allowNeeded(host, on) });
    remote.set(host, broker);
    framedAt.set(broker, Date.now());
    return broker;
  } catch {
    return undefined;
  }
}

/** When each kept broker was framed: one that hasn't loaded STALE_MS later counts as broken. */
const framedAt = new WeakMap<HostBroker, number>();
const STALE_MS = 30_000;

/** A host that gave no answer to go by (offline, 5xx) is looked up again after RETRY_MS, in this window. */
export const retryAfter = new Map<string, number>();
const RETRY_MS = 60_000;

/** How long a host found without a broker isn't looked up again. */
const MISS_MS = 6 * 60 * 60 * 1000;
const missKey = (host: string) => `alto:dbat-miss:${host}`;

export function missedLately(host: string): boolean {
  try {
    const at = Number(localStorage.getItem(missKey(host)));
    return at > 0 && Date.now() - at < MISS_MS;
  } catch {
    return false;
  }
}

function noteMiss(host: string): void {
  try {
    localStorage.setItem(missKey(host), String(Date.now()));
  } catch {
    // Storage blocked: looked up again on the next app that needs it.
  }
}
