// Settings → Local actor host: the host this shell connected to (its URL,
// host token and DPoP key), kept in the shell's IndexedDB on the dashboard
// origin. App frames run on their own origins and never read it; requests
// to the host go from this page (local-host.ts). While a host is connected,
// it is registered as the "local" actor host.
//
// Adding one: addHost() sends the page to the host's authorize page; the host
// sends it back to /settings with a code, and finishAddHost() trades it for
// the token. This shell's client_id is its metadata document
// (/oauth-client.json, served by the dashboard worker).
import { META, req, store } from "../db";
import { registerActorHost } from "./hosts";
import { LocalActorHost, authorizeUrl, hostOrigin, newAuthorization, newDpopKey, redeemCode, revokeHostToken } from "./local-host";

const KEY = "local-actor-host";
const PENDING = "appos-host-pending";
const listeners = new Set<() => void>();
let unregister: (() => void) | undefined;

export interface ConnectedHost {
  url: string;
  token: string;
  key: CryptoKeyPair;
  addedAt: number;
}

/** This shell as an OAuth client: its metadata document's URL, and where hosts send the user back. */
export const clientId = () => `${location.origin}/oauth-client.json`;
export const redirectUri = () => `${location.origin}/settings`;

export async function loadHost(): Promise<ConnectedHost | undefined> {
  try {
    return ((await req((await store("readonly", META)).get(KEY))) as ConnectedHost | undefined) ?? undefined;
  } catch {
    return undefined;
  }
}

function register(host: ConnectedHost | undefined) {
  unregister?.();
  unregister = undefined;
  if (!host) return;
  try {
    unregister = registerActorHost(new LocalActorHost(host));
  } catch {
    /* a stored config this build can't read: shown as not connected */
  }
}

const changed = () => {
  for (const fn of listeners) fn();
};

/** Registers the connected host, if any (the shell calls this at start). */
export async function startLocalHost(): Promise<void> {
  register(await loadHost());
}

/** Starts adding a host: off to its authorize page. Throws with a message for the settings page. */
export async function addHost(raw: string): Promise<void> {
  const typed = raw.trim();
  const url = hostOrigin(typed.includes("://") ? typed : `https://${typed}`);
  if (!url) throw new Error("The host's URL must be https (http only on localhost).");
  const { verifier, challenge, state } = await newAuthorization();
  sessionStorage.setItem(PENDING, JSON.stringify({ url, verifier, state }));
  location.assign(authorizeUrl(url, { clientId: clientId(), redirectUri: redirectUri(), challenge, state }));
}

/**
 * The host's answer on /settings (`?code=…&state=…` or `?error=…`), once:
 * the token for a code, kept with a new DPoP key. Undefined when the page
 * wasn't opened by a host; throws with a message when it went wrong.
 */
export async function finishAddHost(search: string): Promise<ConnectedHost | undefined> {
  const q = new URLSearchParams(search);
  if (!q.has("state") || (!q.has("code") && !q.has("error"))) return undefined;
  history.replaceState(history.state, "", location.pathname);
  const raw = sessionStorage.getItem(PENDING);
  sessionStorage.removeItem(PENDING);
  const pending = raw ? (JSON.parse(raw) as { url: string; verifier: string; state: string }) : undefined;
  if (!pending || pending.state !== q.get("state")) throw new Error("That answer from the host doesn't match a request from here. Add the host again.");
  // RFC 9207: the host says who answered; another host's answer is refused.
  const iss = q.get("iss");
  if (iss !== null && iss !== pending.url) throw new Error("That answer came from another host. Add the host again.");
  const error = q.get("error");
  if (error) throw new Error(error === "access_denied" ? "The host said no." : `The host refused: ${q.get("error_description") ?? error}.`);
  const key = await newDpopKey();
  const token = await redeemCode(pending.url, { code: q.get("code")!, verifier: pending.verifier, clientId: clientId(), redirectUri: redirectUri(), key });
  const host: ConnectedHost = { url: pending.url, token, key, addedAt: Date.now() };
  await req((await store("readwrite", META)).put(host, KEY));
  register(host);
  changed();
  return host;
}

/** Forgets the host here and revokes its token there. */
export async function removeHost(): Promise<void> {
  const host = await loadHost();
  await req((await store("readwrite", META)).delete(KEY));
  register(undefined);
  changed();
  if (host) await revokeHostToken(host.url, host.token, host.key).catch(() => {});
}

export function onHostChanged(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
