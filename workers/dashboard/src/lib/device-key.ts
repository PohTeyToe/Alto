// This browser's key for starting agents, and what it signs. A computer starts an agent only when a device its
// person added there signed the start, or once that person said yes to it on the computer itself (a host that `asksNew`:
// harness-sdk packages/harness-launcher/harness-launcher/src/admit.ts; one without refuses it, its
// packages/agentbase/agentbase/src/devices.ts), so what passes the start on can't make or change one. The key is the shell's own (kept.ts shellKey), one per person
// and browser, and can't be read out; no app gets it. An app has a start signed only through Alto's start sheet, and its person's words
// for a file of its own (sign-words.ts). The host knows it by its code, which the person types there.
//
// Signed (@statewire/signature, event `session.start`): the session's id, made here, the provider, the folder, the
// first message, the model and the effort, for that one host. What opens in the session, its name and later messages aren't.
// So a host that asks for this runs no start, unasked, that no browser of its person's made. That isn't proof against the cloud,
// which serves this page: one taken over could have it sign. A host that asks its person
// (`confirms`) can stop that one, unless the browser is on its list and the folder allowed: that it runs unasked. One without
// `confirms` has no question, and runs every start whose signature checks out. Nor does
// this signature cover an agent that runs: what its files say reaches it through the cloud unsigned, and so does what the
// person writes to it in an app that doesn't have their words signed. A start with no first message is signed as such, and that agent hears everything it is told that way.
import { formatCode, pairingCode, sign } from "@statewire/signature";
import type { HostStart } from "../../../cloud/agent-sessions";
import { randomId } from "../../../cloud/b64";
import { loadAccount } from "./cloud";
import { shellKey } from "./kept";
import { toBase64Url } from "./swbn/keys";

/** The shell's own key, for the person signed in. */
export async function deviceKey(): Promise<CryptoKeyPair> {
  const account = await loadAccount();
  if (account.status !== "signed-in") throw new Error("Sign in to Alto first.");
  return shellKey(account.user.id).catch(() => {
    throw new Error("This browser can't keep the key Alto signs with. Allow Alto to store data here, or use another browser.");
  });
}

/** This browser's code, as a host lists it (`kid`) and as people read it (`shown`). */
export async function deviceCode(): Promise<{ kid: string; shown: string }> {
  const raw = await crypto.subtle.exportKey("raw", (await deviceKey()).publicKey);
  const kid = await pairingCode(toBase64Url(new Uint8Array(raw)));
  return { kid, shown: formatCode(kid) };
}

/** A start for `host`, signed: the new session's id and the signature POST /agents takes with it. */
export async function signStart(host: string, start: HostStart): Promise<{ id: string; signature: unknown }> {
  const id = `as_${randomId(16)}`;
  // `aud` is a name the host writes the same (devices.ts), whichever address Alto is open at: nothing is fetched there.
  const signature = await sign(await deviceKey(), { aud: `https://alto-os.com/agentbase/hosts/${host}`, event: "session.start", to: { host }, data: { id, ...start } });
  return { id, signature };
}
