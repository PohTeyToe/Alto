// What an app by itself opens: the one rule, asked wherever a file is about to open here (main.tsx Frame, which starts
// every frame, and find.ts, which looks for the file first), whatever named it: the address, the file kept as last, the
// menu, the app's own ask.
//
// The window has this app's name and icon, so only this app's files open in it. And an app that is one file (no
// alto.extension: Chat) shows no file's name, so there it is the person's own or nothing: its home file, as its host
// last listed it to them (LiveFile.home; a host lists that for its owner alone), or a file on this device alone.
// Somebody else's, which they may well open, would pass for their own. It opens in Alto, where its tab says whose it is.
import type { InstalledApp } from "../apps/records/model";
import { signOutUnderWay } from "../account/session";
import { signOutNoted } from "../account/sign-in/signing-out";
import type { LiveFile } from "../files/livefile/records";
import { personHere } from "../account/person-here";
import { miniOf, type MiniApp } from "./apps";

export function opensHere(app: MiniApp, installed: Pick<InstalledApp, "bundleId" | "extension"> | undefined, file: LiveFile | undefined): boolean {
  if (!file || !installed || miniOf(installed.bundleId) !== app) return false;
  if (installed.extension) return true;
  return file.home === true || (file.kind === "local" && !file.actor && !file.actors && !file.live);
}

/**
 * Under what the app may keep a copy of what `file` shows on this device, to show while the file can't be reached (launch's
 * keptCopy); undefined: no copy. Only of a file whose record here was written under this very person's sign-in (`of`), while they are the one
 * here: signed in, or, with no network to ask, the one who was here last, with no sign-out begun in any tab. A record
 * that is nobody's yet, or whose owner isn't known (`unread`), or a draft made without an account, gets none: without
 * network nothing else stands between such a copy and whoever opens the file's address. So a copy somebody left behind
 * (a sign-out without network doesn't reach a closed app's storage) is never shown to the next person: their own record
 * of the same file is another, and nothing was kept under it. And the key names the person as well as the record (a hash
 * of both, which tells the app neither): a record that ever came to be somebody else's would find nothing of whoever had
 * it before.
 */
export async function keepsCopy(file: LiveFile): Promise<string | undefined> {
  const here = personHere();
  if (!here || file.of !== here || file.unread || file.guest || signOutNoted() || signOutUnderWay()) return undefined;
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${here} ${file.id}`));
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
}
