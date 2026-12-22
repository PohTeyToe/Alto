// Browse opened at a place of its own, by its address (apps/browse/src/main.tsx placeAt): a folder on Home, and Trash,
// which is Browse's alone. For a person who removed Browse, opening either adds it again.
import { copyOf } from "../../app-moves";
import { listApps } from "./apps";
import { catalogEntry, storeApp } from "./catalog";
import { openApp } from "./files";
import type { OpenAt } from "./opening";
import { BROWSE_ENTRY } from "./public-apps";
import { untilRemoved } from "./remove-app";

/** Trash: what the person deleted on a host that keeps it (the Alto cloud), until it is deleted for good. A Browse from before it had this address opens at Recents, with Trash in its sidebar. */
export const BROWSE_TRASH = "/?trash";

/** Browse at `path`, to open as any file is (opening.ts openAt): adds Browse where it isn't here. Undefined as openApp has it. */
export async function openBrowse(path: string): Promise<OpenAt | undefined> {
  await untilRemoved(BROWSE_ENTRY.id);
  const app = copyOf(await listApps(), BROWSE_ENTRY.id) ?? (await storeApp(catalogEntry(BROWSE_ENTRY)!));
  const id = await openApp(app.id);
  return id === undefined ? undefined : { id, path };
}
