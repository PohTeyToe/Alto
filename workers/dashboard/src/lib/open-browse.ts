// Browse opened at a place of its own, by its address (apps/browse/src/main.tsx startPlace): a folder on Home, and Trash,
// which is Browse's alone. For a person who removed Browse, opening either adds it again.
import { copyOf } from "../../app-moves";
import { listApps } from "./apps";
import { catalogEntry, storeApp } from "./catalog";
import { openApp } from "./files";
import { BROWSE_ENTRY } from "./public-apps";
import { untilRemoved } from "./remove-app";
import { closeTab, getTabs, openTab, setStartPath } from "./tabs";

/** Trash: what the person deleted on a host that keeps it (the Alto cloud), until it is deleted for good. A Browse from before it had this address opens at Recents, with Trash in its sidebar. */
export const BROWSE_TRASH = "/?trash";

/** The tab Browse is in, starting at `path`: one open already starts over there. */
export async function openBrowse(path: string): Promise<string> {
  await untilRemoved(BROWSE_ENTRY.id);
  const app = copyOf(await listApps(), BROWSE_ENTRY.id) ?? (await storeApp(catalogEntry(BROWSE_ENTRY)!));
  const id = await openApp(app.id);
  const open = getTabs().includes(id);
  if (open) {
    closeTab(id);
    // Its frame goes before the tab is there again: Browse may be what shows, and no address changes then.
    await new Promise((done) => setTimeout(done, 50));
  }
  setStartPath(id, path);
  if (open) openTab(id);
  return id;
}
