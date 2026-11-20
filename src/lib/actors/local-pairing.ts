// Settings → Local actor host: the host this device paired with (its URL
// and pairing key), kept in the shell's IndexedDB on the dashboard origin.
// App frames run on their own origins and never read it; requests to the
// host go from this page (local-host.ts). While a host is paired, it is
// registered as the "local" actor host.
import { META, req, store } from "../db";
import { appToken, loadAccount } from "../cloud";
import { registerActorHost } from "./hosts";
import { LocalActorHost, hostOrigin, isHostKey, type LocalHostConfig } from "./local-host";

const KEY = "local-actor-host";
const listeners = new Set<() => void>();
let unregister: (() => void) | undefined;

export interface PairedHost {
  url: string;
  key: string;
  /** The owner the host pinned at pairing (their appOS user id). */
  owner: string;
  pairedAt: number;
}

const deps = {
  token: async (did: string, fresh?: boolean) => (await appToken(did, fresh)).token,
  signedIn: async () => (await loadAccount()).status === "signed-in",
};

export async function loadPairedHost(): Promise<PairedHost | undefined> {
  try {
    return ((await req((await store("readonly", META)).get(KEY))) as PairedHost | undefined) ?? undefined;
  } catch {
    return undefined;
  }
}

function register(paired: PairedHost | undefined) {
  unregister?.();
  unregister = undefined;
  if (!paired) return;
  try {
    unregister = registerActorHost(new LocalActorHost(paired, deps));
  } catch {
    /* a stored config this build can't read: shown as unpaired */
  }
}

/** Registers the paired host, if any (the shell calls this at start). */
export async function startLocalHost(): Promise<void> {
  register(await loadPairedHost());
}

/**
 * Pairs with a host: checks the URL and key, has the host pin (or confirm)
 * the signed-in user as its owner, then keeps it. Throws with a message for
 * the settings page.
 */
export async function pairHost(config: LocalHostConfig): Promise<PairedHost> {
  const url = hostOrigin(config.url);
  if (!url) throw new Error("The host's URL must be https (http only on localhost).");
  const key = config.key.trim();
  if (!isHostKey(key)) throw new Error("That doesn't look like a pairing key.");
  if (!(await deps.signedIn())) throw new Error("Sign in first: local actors use your appOS account.");
  const { owner } = await new LocalActorHost({ url, key }, deps).pair();
  const paired: PairedHost = { url, key, owner, pairedAt: Date.now() };
  await req((await store("readwrite", META)).put(paired, KEY));
  register(paired);
  for (const fn of listeners) fn();
  return paired;
}

export async function unpairHost(): Promise<void> {
  await req((await store("readwrite", META)).delete(KEY));
  register(undefined);
  for (const fn of listeners) fn();
}

export function onPairedHostChanged(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
