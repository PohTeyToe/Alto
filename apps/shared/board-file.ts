import { alto, CloudError, type LiveFile, type LiveWorker } from "@alto-os/sdk";
import { beginning, draftOf, leftOf, madeForKept, openFile, startsHere, type Begun, type Sent } from "alto-ui/begun";
import { errorText } from "alto-ui/error-text";

export type LiveBoardFile = { worker: LiveWorker; file?: string; begun?: Begun; left?: Sent[]; moveIn: string[] };
export type BoardFile = LiveBoardFile | { local: string; id?: string } | { problem: string };

export async function openBoard(kind: string, options: {
  /** Base localStorage key for browser-kept boards (`<key>` signed out, `<key>:<id>` for a device file). */
  storageKey: string;
  hasKept(key: string, id: string): boolean;
  /** Keys to move into an owned cloud file; defaults to this file's key and the signed-out key when present. */
  moveIn?(prefix: string): string[];
}): Promise<BoardFile | undefined> {
  const localKey = (id?: string) => (id ? `${options.storageKey}:${id}` : options.storageKey);
  let file: LiveFile | undefined;
  let id: string | undefined;
  try {
    file = await alto.liveFile();
    if (startsHere(file)) {
      if (!options.hasKept(localKey(file.id), file.id)) {
        const begun = beginning(file, kind);
        return { worker: begun.worker, file: file.id, begun, left: leftOf(file.id, true), moveIn: [] };
      }
      id = await madeForKept(file, kind);
    }
    if (!id && file && !file.actor) return { local: localKey(file.id), id: file.id };
    id ??= file?.actor ?? (await alto.files.open({ kind }))?.ids[0];
  } catch (e) {
    if (e instanceof CloudError && e.code === "signed-out") return { local: localKey() };
    return { problem: `Open this app from Alto. (${errorText(e)})` };
  }
  if (!id) return;

  // Once a file is named, a failed open must never substitute a local board for it.
  try {
    const draft = draftOf(file);
    const worker = await openFile(id, draft);
    const left = file && leftOf(file.id);
    const moveIn = !draft && worker.roles.includes("owner")
      ? options.moveIn
        ? options.moveIn(options.storageKey)
        : [...(file?.id ? [localKey(file.id)] : []), options.storageKey].filter((key) => localStorage.getItem(key))
      : [];
    return { worker, file: draft ?? (left?.length ? file?.id : undefined), left, moveIn };
  } catch (e) {
    return { problem: errorText(e) };
  }
}
