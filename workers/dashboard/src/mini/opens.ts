// What an app by itself opens: the one rule, asked wherever a file is about to open here (main.tsx Frame, which starts
// every frame, and find.ts, which looks for the file first), whatever named it: the address, the file kept as last, the
// menu, the app's own ask.
//
// The window has this app's name and icon, so only this app's files open in it. And an app that is one file (no
// alto.extension: Chat) shows no file's name, so there it is the person's own or nothing: its home file, as its host
// last listed it to them (LiveFile.home; a host lists that for its owner alone), or a file on this device alone.
// Somebody else's, which they may well open, would pass for their own. It opens in Alto, where its tab says whose it is.
import type { InstalledApp } from "../apps/records/model";
import type { LiveFile } from "../files/livefile/records";
import { miniOf, type MiniApp } from "./apps";

export function opensHere(app: MiniApp, installed: Pick<InstalledApp, "bundleId" | "extension"> | undefined, file: LiveFile | undefined): boolean {
  if (!file || !installed || miniOf(installed.bundleId) !== app) return false;
  if (installed.extension) return true;
  return file.home === true || (file.kind === "local" && !file.actor && !file.actors && !file.live);
}
