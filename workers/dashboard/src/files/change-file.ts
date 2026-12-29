// What the shell's own pages do to a file from its menu (a start page's card, the sidebar's row): rename, move,
// delete or share it, as the Files app does (files/library.ts).
import { CLOUD } from "../lib/live-workers/model";
import { filesChange } from "./library";
import type { HomeFile } from "../lib/files";
import { openShare } from "../runtime/sandbox/sandbox";
import { eraseAppData } from "../runtime/sandbox/erase";

/**
 * Renames, moves, deletes or shares the file. The page asked before a delete already, and says so (deleteGuards).
 */
export async function changeFile(f: HomeFile, op: "rename" | "move" | "delete" | "share", more: Record<string, unknown> = {}) {
  await filesChange(f.app.bundleId, { op, key: f.key, from: f.title, ...more }, { erase: eraseAppData, share: openShare, open: () => {}, askFork: async () => false, askGone: async () => true }, true);
}

/** Whether the person may rename it, as files-app.ts's rename has it: a file on this device, or their own in the cloud. */
export const canRename = (f: HomeFile) => !f.workspace && (f.liveWorker ? f.host === CLOUD && f.role === "owner" : !!f.liveFile);
