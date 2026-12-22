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

/** The drafts this page knows of, by LiveWorker: one just made (files.ts newOf), or read since, has its Save from its tab's first paint. */
const known = new Set<string>();
export const noteDraft = (lw: string) => void known.add(lw);

/** Whether a tab's file is a draft, which only its owner has: read again as files change here and as Alto gets the focus back (it may have been saved elsewhere). */
export function useIsDraft(file: TabFile | null): boolean {
  const lw = file?.lw;
  const [draft, setDraft] = useState(!!lw && known.has(lw));
  useEffect(() => {
    setDraft(!!lw && known.has(lw));
    if (!lw) return;
    let gone = false;
    let again: ReturnType<typeof setTimeout> | undefined;
    const read = () => {
      clearTimeout(again);
      isCloudDraft(lw).then(
        (is) => {
          known[is ? "add" : "delete"](lw);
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
  }, [lw]);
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
