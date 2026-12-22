// Drafts: files on the Alto cloud that are in none of the person's folders until they save them. Alto itself saves them,
// for every app: ⌘S or Ctrl+S (in an app that does nothing with the key, sandbox.ts alto:save-key, or in the shell), the
// Save on a draft's tab (components/SaveDraft.tsx), Share, and Move in Files.
import { useEffect, useState } from "react";
import { getApp, type InstalledApp } from "./apps";
import type { TabFile } from "./file-agents";
import { getLiveFile, onLiveFilesChanged } from "./live-files";
import { classesOf, currentPick, isCloudDraft, saveFile } from "./picker";
import { say } from "./say";

/**
 * Whether New makes a draft of this app at once, asking nothing: an app of documents. Not one with a home file
 * (alto.home: its file is a place the person comes back to, a community or a log, not one of many), nor one whose files
 * are servers (alto.placement "server": a repository others reach by its address): those ask for a name and a place.
 */
export const startsAsDraft = (app: InstalledApp): boolean => !!app.extension && !app.home && app.placement !== "server" && !app.remote && classesOf(app).length > 0;

/** How soon a draft is asked about again while the cloud can't be read. */
const AGAIN_MS = 5_000;

/**
 * The tabs whose files were drafts when last read, or were just made as one (files.ts newOf), kept on this device: such
 * a tab has its Save from its first paint, before its file or the cloud is read. The newest MOST of them.
 */
const KEPT = "alto:drafts";
const MOST = 100;
let drafts: string[] = [];
try {
  const kept: unknown = JSON.parse(localStorage.getItem(KEPT) ?? "[]");
  if (Array.isArray(kept)) drafts = kept.filter((id) => typeof id === "string");
} catch {
  // Nothing kept: each is known once the cloud is read.
}

/** Notes whether the file of tab `id` (its live file) is a draft. */
export function noteDraft(id: string, is = true): void {
  if (drafts.includes(id) === is) return;
  drafts = [...drafts.filter((d) => d !== id), ...(is ? [id] : [])].slice(-MOST);
  try {
    localStorage.setItem(KEPT, JSON.stringify(drafts));
  } catch {
    // For this page only.
  }
}

/** Whether the file of tab `id` is a draft, which only its owner has: read again as files change here and as Alto gets the focus back (it may have been saved elsewhere). */
export function useIsDraft(id: string, file: TabFile | null): boolean {
  const lw = file?.lw;
  const [draft, setDraft] = useState(() => drafts.includes(id));
  useEffect(() => {
    setDraft(drafts.includes(id));
    if (!lw) return;
    let gone = false;
    let again: ReturnType<typeof setTimeout> | undefined;
    const read = () => {
      clearTimeout(again);
      isCloudDraft(lw).then(
        (is) => {
          noteDraft(id, is);
          if (!gone) setDraft(is);
        },
        // Not known: what was known stands, until it is.
        () => !gone && (again = setTimeout(read, AGAIN_MS)),
      );
    };
    read();
    const offFiles = onLiveFilesChanged(read);
    window.addEventListener("focus", read);
    return () => {
      gone = true;
      clearTimeout(again);
      offFiles();
      window.removeEventListener("focus", read);
    };
  }, [id, lw]);
  return draft;
}

/**
 * Save, for the file tab `id` runs: a draft's name and folder are asked; any other file is saved already, and that is
 * said. Nothing for an app without files, or while one of the shell's file dialogs is up.
 */
export async function saveTab(id: string): Promise<void> {
  if (currentPick()) return;
  const file = await getLiveFile(id);
  if (!file) return;
  const app = await getApp(file.app);
  if (!app?.extension) return;
  if (!file.actor) return say(file.live ? "Saved" : "Saved on this device");
  try {
    if (await saveFile(app, file.actor, { name: file.title && file.title !== "Untitled" ? file.title : app.name })) say("Saved");
  } catch (e) {
    say(e instanceof Error ? e.message : String(e), true);
  }
}
