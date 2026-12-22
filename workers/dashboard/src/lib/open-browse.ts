// Browse opened at a place of its own, by its address (apps/browse/src/main.tsx startPlace): a folder on Home, and Trash,
// which is Browse's alone. For a person who removed Browse, opening either adds it again.
import { copyOf } from "../../app-moves";
import { listApps } from "./apps";
import { catalogEntry, storeApp } from "./catalog";
import { openApp } from "./files";
import { BROWSE_ENTRY } from "./public-apps";
import { untilRemoved } from "./remove-app";

/** Trash: what the person deleted on a host that keeps it (the Alto cloud), until it is deleted for good. A Browse from before it had this address opens at Recents, with Trash in its sidebar. */
export const BROWSE_TRASH = "/?trash";

/**
 * The address in the shell that has Browse at `path`, for a navigation: one that runs goes there as it is (AppView sends
 * it the page its address names, which it takes as Back: apps/browse/src/main.tsx), any other starts there.
 */
export async function openBrowse(path: string): Promise<string> {
  await untilRemoved(BROWSE_ENTRY.id);
  const app = copyOf(await listApps(), BROWSE_ENTRY.id) ?? (await storeApp(catalogEntry(BROWSE_ENTRY)!));
  return `/apps/${await openApp(app.id)}${path.slice(1)}`;
}
