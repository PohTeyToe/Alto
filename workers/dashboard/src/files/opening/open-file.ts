import { type InstalledApp, openedHere } from "../../lib/apps";
import { pressedInAlto } from "../../lib/first-open";
import { findOrCreateLiveFile, type LiveFile } from "../../lib/live-files";
import { looksUp } from "../../platform/telemetry/timing-watch";
import type { HomeFile } from "../listing/entries";
import { installRef } from "../file-app";

/** This device's live file for a LiveWorker file: the one it has, or a new one. Returns the live file's id to open. */
export async function liveFileForLiveWorker(app: Pick<InstalledApp, "id" | "bundleId" | "name">, liveWorker: string, from: LiveFile["from"] = "home", title?: string): Promise<string> {
  // Found or made in one go: two presses at once open one.
  return (await findOrCreateLiveFile(app, (files) => files.find((g) => g.kind === "cloud" && g.actor === liveWorker), { kind: "cloud", actor: liveWorker, from, ...(title ? { title } : {}) })).id;
}

/**
 * Opens a Home file: the live file id to navigate to. Someone else's file brings an app the person didn't add, which
 * this press counts for (first-open.ts); a file of their own, one they had.
 */
export async function openHomeFile(f: HomeFile): Promise<string> {
  if (f.liveFile) return f.liveFile.id;
  const found = looksUp();
  const app = f.install ? await installRef(f.install, f.role === "owner" ? undefined : "link") : f.app;
  if (f.install) await pressedInAlto(app.id);
  else if (f.role && f.role !== "owner") await openedHere(app.id, "link");
  return found(await liveFileForLiveWorker(app, f.liveWorker!, "home", f.saved !== app.name ? f.saved : undefined));
}

/**
 * What a file runs as where Alto shows it itself, on Home or in Browse (inline-frames.ts showFileIn): its app here, and this
 * device's live file for it. One never opened here runs on a live file of the frame's own, kept nowhere, so showing a
 * file doesn't open it (it isn't in Recents). And it adds no app: a file whose app isn't here can't be shown until it is
 * opened.
 */
export function fileShown(f: HomeFile): { appId: string; liveFile: LiveFile } {
  if (f.install) throw new Error(`${f.app.name} isn't here yet. Opening the file adds it.`);
  return { appId: f.app.id, liveFile: f.liveFile ?? { id: crypto.randomUUID(), app: f.app.id, did: f.app.bundleId, kind: "cloud", actor: f.liveWorker!, from: "file", createdAt: Date.now() } };
}
