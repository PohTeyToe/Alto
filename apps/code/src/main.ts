// Code on appOS: Code-OSS's workbench on files kept on this device. In appOS each of the app's files is a workspace
// of its own, "Workspace" in a folder named by the file's id; a tab of its own opens "Workspace"; either opens the
// folder in ?folder= instead (File > Open Recent sets it). Framed by another site (appos-host), it first asks that page
// for its workspace (seed.ts) and opens that, or the folder in ?folder=. In a frame of its own page with ?devhost=, it's the runner's Extension
// Development Host (devhost.ts).
import { appos, type LiveFile } from "@assistant-ui/appos";
import { askForClipboardOnPaste } from "./clipboard";
import { devHostOf } from "./devhost";
import { DEV_HOST_FOLDER } from "./options/store-port";
import { serveEmbed } from "./seed";
import { ensureDirectory, openStore, remove } from "./store";
import { startWorkbench, type Workbench } from "./workbench";

const DEFAULT_FOLDER = "Workspace";

/**
 * Who runs this page: "site" when a site frames it (appos.onSite), else the appOS file it runs, which is undefined in a
 * tab of its own and in appOS from before live files.
 */
async function shell(): Promise<"site" | LiveFile | undefined> {
  if (window.parent === window) return undefined;
  if (await appos.onSite()) return "site";
  return appos.liveFile().catch(() => undefined);
}

const db = await openStore();
const devHost = await devHostOf();
const file = devHost ? undefined : await shell();

if (!devHost) askForClipboardOnPaste();

if (devHost) {
  // The folder its terminals' Linux mounts (options/store-port.ts).
  await ensureDirectory(db, DEV_HOST_FOLDER);
  await startWorkbench(db, undefined, [], devHost);
} else if (file === "site") {
  // The parent appOS's sandbox checked (inject.ts, as the SDK reads it), never "*": a page that frames this one now
  // could be any page. Without one (a sandbox from before it named the parent, Firefox's missing ancestorOrigins), no
  // message goes.
  const parentOrigin =
    ((window as unknown as Record<string, unknown>)["appos:parent"] as string | undefined) ?? location.ancestorOrigins?.[0];
  const url = new URL(location.href);
  let workbench: Workbench | undefined;
  await serveEmbed(db, url.searchParams.get("folder"), {
    async start(folder, open) {
      await ensureDirectory(db, `/${folder}`);
          workbench = await startWorkbench(db, folder, open);
    },
    run: async (command) => workbench?.run(command),
    reopen() {
      url.searchParams.delete("folder");
      location.replace(url);
    },
    post: (message) => parentOrigin && window.parent.postMessage(message, parentOrigin),
  });
} else {
  // A file deleted in appOS takes its workspace with it. Deleting the app's last file erases the whole origin anyway.
  appos.onLiveFileRemoved(async (ids) => {
    for (const id of ids) await remove(db, `/${id}`).catch(() => {});
  });
  // Under the id, so the Explorer and the title show a name rather than the id.
  const folder = new URL(location.href).searchParams.get("folder") || (file ? `${file.id}/${DEFAULT_FOLDER}` : DEFAULT_FOLDER);
  await ensureDirectory(db, `/${folder}`);
  await startWorkbench(db, folder);
}
