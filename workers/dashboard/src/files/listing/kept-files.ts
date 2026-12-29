// The person's files as they were last listed, so that what shows them has them at once: the sidebar each time it opens,
// and as Alto starts. The hosts are asked all the same, and what they say takes its place. In memory, and what is on
// hosts on this device too, one person's at a time, until they sign out (account/sign-in/sign-out.ts signOut).
import { CLOUD } from "../../lib/live-workers/model";
import { onPersonHere, personHere } from "../../lib/person-here";
import { deviceStore } from "../../platform/storage/device-store";
import { listApps } from "../../apps/records/store";
import { listLiveFiles } from "../livefile/records";
import { wentFromHere } from "../livefile/remove";
import type { HomeFile, HostFolder } from "./entries";
import type { FileTree, ListingState } from "./tree";
import type { FileHost } from "../location";

/** A file without what this device has of it anyway: its app is here by its id, or whole where it isn't here. */
type KeptFile = Omit<HomeFile, "app" | "liveFile" | "at"> & { app: string | HomeFile["app"] };
interface Kept {
  user?: string;
  files: KeptFile[];
  folders: HostFolder[];
}
/** The most that are kept: the ones opened last. */
const MOST = 500;

const device = deviceStore<Kept>("alto:files", (kept) => {
  const { user, files, folders } = (kept ?? {}) as Partial<Kept>;
  return typeof user === "string" && Array.isArray(files) && Array.isArray(folders) ? { user, files, folders } : { files: [], folders: [] };
});
let last: FileTree | undefined;

/** Signed out: nothing of the person's stays. */
export const forgetFiles = (): void => {
  last = undefined;
  device.change(() => ({ files: [], folders: [] }));
};
onPersonHere(() => (last = undefined));

/** A listing from before, with every host in it still to be asked. */
function before(files: HomeFile[], folders: HostFolder[]): FileTree {
  const hosts = new Set<FileHost>([CLOUD, ...files.map((f) => f.host), ...folders.map((d) => d.host)]);
  return { files: files.filter((f) => !wentFromHere(f.liveWorker)), folders, trash: [], states: new Map([...hosts].map((h): [FileHost, ListingState] => [h, "loading"])) };
}

/** The files as this page last had them. */
export const filesNow = (): FileTree | undefined => last && before(last.files, last.folders);

/** Whether this device kept files of who is here: then they come in a moment, before any host answers. */
export const hasKept = (): boolean => {
  const { user } = device.read();
  return user !== undefined && user === personHere();
};

/** The same, or as this device kept them from an earlier visit; undefined where it has none of who is here. */
export async function keptFiles(): Promise<FileTree | undefined> {
  if (last) return filesNow();
  if (!hasKept()) return undefined;
  const kept = device.read();
  const [apps, liveFiles] = await Promise.all([listApps(), listLiveFiles()]);
  const files = kept.files.flatMap((f): HomeFile[] => {
    const app = typeof f.app === "string" ? apps.find((a) => a.id === f.app) : f.app;
    const liveFile = liveFiles.find((g) => g.actor !== undefined && g.actor === f.liveWorker);
    return app ? [{ ...f, app, ...(liveFile ? { liveFile, at: liveFile.openedAt ?? liveFile.createdAt } : {}) }] : [];
  });
  return before(files, kept.folders);
}

/** Notes `tree` as the files there are; on this device once all of them are in. */
export function keepFiles(tree: FileTree): void {
  last = tree;
  const user = personHere();
  if (!user || tree.states.size) return;
  const files = tree.files.flatMap(({ liveFile: _, at: __, app, ...f }): KeptFile[] => (f.liveWorker ? [{ ...f, app: f.install ? app : app.id }] : [])).slice(0, MOST);
  const next: Kept = { user, files, folders: tree.folders };
  device.change((was) => (JSON.stringify(was) === JSON.stringify(next) ? was : next));
}
