// An app's own files (apps/examples/gallery/api/frame-protocol.md, "Files & storage"): alto.files.list(), recent() and
// open(address). An app may list the files of its own type (its DID) that the person can reach, on every host and
// this device, and only what they are: name, folder, host, when it changed and was opened here, whether it is
// shared, and its address. Never their data, and never a LiveWorker's id or a live file's id: the shell opens one,
// given its address, after finding that address among this app's files the person can reach. Anything else
// (another app's file, one they can't reach, an address that names nothing) gets the one answer "no-file". Other
// apps' files reach an app only through the shell's Open and New dialogs (src/lib/picker.ts).
import type { AppSummary, InstalledApp } from "./apps";
import { backendApp, listLiveWorkers } from "./backend";
import { filesUnread, ownCloudTree } from "./cloud";
import type { AppFile } from "../../../../packages/sdk/src/index.ts";
import { fileUrl, folderNames, homeFiles, hostLabel, type HomeFile, type HostFolder, type HostName } from "./files";
import { hiddenLiveWorkers, liveFilesOf, type LiveFile } from "./live-files";
import { liveWorkerHosts, type LiveWorkerEntry } from "./live-workers/hosts";
import { CLOUD } from "./live-workers/model";
import { toBase64Url } from "./swbn/keys";


/** An app file and the Home file it is, which never leaves the shell. */
export interface Own {
  entry: AppFile;
  file: HomeFile;
}

/**
 * A file without an address yet (on another host, or on this device): a stand-in only open() takes, made from its
 * app and its id (the same on every device for a LiveWorker), but not the id: nothing opens it but the shell.
 */
async function standIn(did: string, key: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${did}\n${key}`));
  return `appos:file:${toBase64Url(new Uint8Array(digest).slice(0, 16))}`;
}

/** A folder's path from its host's top ("Work/Plans"), "" at the top or for a folder it doesn't know. */
const folderPath = (folders: readonly HostFolder[], id: string | undefined, host = CLOUD) => folderNames(folders, id, host).join("/");

/**
 * The app's files the person can reach, from its Home files (appHomeFiles): its type (DID), and on a host only those a
 * host lists for them (a LiveWorker this device only remembers may be gone or no longer shared). No workspaces.
 */
async function ownFiles(did: string, files: readonly HomeFile[], folders: readonly HostFolder[], origin: string): Promise<Own[]> {
  const reachable = files.filter((f) => f.app.bundleId === did && !f.workspace && !f.install && (!f.liveWorker || f.role !== undefined));
  return Promise.all(
    reachable.map(async (f) => ({
      file: f,
      entry: {
        name: f.title,
        // The person's own folders; someone else's file is in none of theirs.
        folder: f.role === "owner" ? folderPath(folders, f.folder, f.host) : "",
        host: hostLabel(f.host),
        ...(f.updated !== undefined ? { updatedAt: f.updated } : {}),
        ...(f.liveFile && f.at !== undefined ? { openedAt: f.at } : {}),
        shared: !!(f.liveFile?.live || f.shared || (f.role && f.role !== "owner")),
        address: fileUrl(f, origin) ?? (await standIn(did, f.key)),
        // On a host: the LiveWorker the app reads it through, for its own start page.
        ...(f.liveWorker ? { actor: f.liveWorker } : {}),
        ...(f.draft ? { draft: true } : {}),
      },
    })),
  );
}

/** A folder path as the app may write it ("/Work/Plans/"): its names, "/" between; case doesn't count. */
const cleanFolder = (p: string) => p.split("/").map((s) => s.trim()).filter(Boolean).join("/").toLowerCase();

/** alto.files.list(): every one, or those in `folder` ("" the top), by name. */
export function listOwn(own: readonly Own[], folder?: string): AppFile[] {
  const want = folder === undefined ? undefined : cleanFolder(folder);
  return own
    .filter((o) => want === undefined || o.entry.folder.toLowerCase() === want)
    .map((o) => o.entry)
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }) || a.host.localeCompare(b.host));
}

const RECENT_LIMIT = { default: 10, max: 50 };

/** alto.files.recent(): those opened on this device, newest first, at most `limit`. */
export function recentOwn(own: readonly Own[], limit: unknown = RECENT_LIMIT.default): AppFile[] {
  const n = typeof limit === "number" && Number.isFinite(limit) ? Math.min(Math.max(Math.floor(limit), 1), RECENT_LIMIT.max) : RECENT_LIMIT.default;
  return own
    .filter((o) => o.entry.openedAt !== undefined)
    .sort((a, b) => b.entry.openedAt! - a.entry.openedAt!)
    .slice(0, n)
    .map((o) => o.entry);
}

/** How many files an app's start page lists under Recent. */
const START_RECENT = 8;

/**
 * An app's start page (src/start): Recent, the files opened on this device, newest first, at most START_RECENT; and
 * All files, by name. In each, a home file (alto.home) comes first.
 */
export function startLists(own: readonly Own[]): { recent: Own[]; all: Own[] } {
  const at = new Map(own.map((o) => [o.entry.address, o]));
  const homeFirst = (entries: AppFile[]) => {
    const list = entries.map((e) => at.get(e.address)!);
    return [...list.filter((o) => o.file.home), ...list.filter((o) => !o.file.home)];
  };
  return { recent: homeFirst(recentOwn(own, START_RECENT)), all: homeFirst(listOwn(own)) };
}


/**
 * One app's files as the Files app lists them, but each on its own: a workspace (a file on this device naming several) doesn't
 * stand in for the files it names here.
 */
function appHomeFiles(
  app: AppSummary,
  liveFiles: readonly LiveFile[],
  liveWorkers: LiveWorkerEntry[],
  hidden: ReadonlySet<string>,
  named: ReadonlyMap<string, HostName>,
): HomeFile[] {
  return homeFiles([app], liveFiles.filter((g) => g.app === app.id && !g.actors), new Map([[app.id, liveWorkers]]), hidden, [], named);
}

/**
 * The cloud folder at `path` ("Work/Plans", "" the top), for an app that moves one of its own files: its id, or
 * undefined when the person has no such folder. Case doesn't count. Throws filesUnread while the cloud can't be read.
 */
export async function ownFolderId(path: string): Promise<string | undefined> {
  const want = cleanFolder(path);
  if (!want) return "";
  const { hostFolders, unread } = await ownCloudTree();
  if (unread) throw filesUnread();
  return hostFolders.find((f) => f.host === CLOUD && folderPath(hostFolders, f.id).toLowerCase() === want)?.id;
}

/** The person's cloud folders, for a start page's Move to folder: each one's id and its path from the top, by path. */
export async function ownFolders(): Promise<{ id: string; path: string }[]> {
  const { hostFolders, unread } = await ownCloudTree();
  if (unread) throw filesUnread();
  return hostFolders
    .filter((f) => f.host === CLOUD)
    .map((f) => ({ id: f.id, path: folderPath(hostFolders, f.id) }))
    .sort((a, b) => a.path.localeCompare(b.path));
}

/**
 * Whether the person surely has no file of the app: the cloud and every other host answered, with none. A list alone
 * (loadOwnFiles) is also empty when a host didn't answer.
 */
export async function surelyNoFiles(app: InstalledApp): Promise<boolean> {
  const [tree, hosts] = await Promise.all([ownCloudTree(), Promise.all(liveWorkerHosts().map((h) => h.list(backendApp(app)).then((l) => !l.length, () => false)))]);
  return !tree.unread && !tree.files.some((f) => f.app.did === app.bundleId) && hosts.every(Boolean);
}

/**
 * The app's files the person can reach now: its LiveWorkers on every host, its files on this device, their names and
 * folders. Throws filesUnread while the cloud can't say those of its own, nor which are drafts.
 */
export async function loadOwnFiles(app: InstalledApp): Promise<Own[]> {
  const { own, unread } = await ownNow(app);
  if (unread) throw filesUnread();
  return own;
}

/**
 * The one of the app's own files `is` names, or undefined (another app's, one they can't reach, nothing). While the cloud
 * can't be read, one on this device or another host is still found; anything else may be the cloud's, and throws filesUnread.
 */
export async function findOwnFile(app: InstalledApp, is: (o: Own) => boolean): Promise<HomeFile | undefined> {
  const { own, unread } = await ownNow(app);
  const file = own.find(is)?.file;
  if (unread && (!file || file.host === CLOUD)) throw filesUnread();
  return file;
}

/** The app's files on this device and on hosts other than the cloud: what a start page still shows while loadOwnFiles throws. */
export const ownFilesElsewhere = async (app: InstalledApp): Promise<Own[]> => (await ownNow(app)).own.filter((o) => o.file.host !== CLOUD);

async function ownNow(app: InstalledApp): Promise<{ own: Own[]; unread: boolean }> {
  const [liveWorkers, liveFiles, hidden, tree] = await Promise.all([
    listLiveWorkers(backendApp(app)),
    liveFilesOf(app.id),
    hiddenLiveWorkers(),
    // Each cloud file's name, folder and address there, and the person's folders.
    ownCloudTree(),
  ]);
  return { own: await ownFiles(app.bundleId, appHomeFiles(app, liveFiles, liveWorkers, hidden, tree.named), tree.hostFolders, location.origin), unread: tree.unread };
}
