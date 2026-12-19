// What Browse shows, from alto.files.all(): the places in its sidebar (Recents, Shared, Trash, and each host), and what
// is in one of them. The files are their hosts': a name and a folder are what the host keeps. Never a file's data.
import type { FileIndex, IndexedFile, IndexedFolder, TrashedFile } from "@alto-os/sdk";
import { findByName } from "alto-ui/find";

/** Where the pane is: one of the sidebar's lists, or a folder on a host ("" is the host's top). */
export type Place = { at: "recents" } | { at: "shared" } | { at: "trash" } | { at: "folder"; host: string; folder: string };
export type SortBy = "name" | "kind" | "date" | "size";

/** One thing in the pane. Its id is its place in the selection. */
export type Entry =
  | { id: string; kind: "folder"; name: string; folder: IndexedFolder }
  | { id: string; kind: "file"; name: string; file: IndexedFile }
  | { id: string; kind: "trashed"; name: string; file: TrashedFile };

export const samePlace = (a: Place, b: Place) => a.at === b.at && (a.at !== "folder" || (b.at === "folder" && a.host === b.host && a.folder === b.folder));

const byName = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
/** Files in the order the person chose; two that tie go by name. Dates and sizes run from the newest and the largest. */
const fileOrder = (sort: SortBy) => (a: IndexedFile, b: IndexedFile) =>
  (sort === "date" ? (b.at ?? 0) - (a.at ?? 0) : sort === "size" ? (b.size ?? 0) - (a.size ?? 0) : sort === "kind" ? byName(a.app.name, b.app.name) : 0) || byName(a.title, b.title) || a.key.localeCompare(b.key);

/** A folder's id in the selection. */
export const folderId = (host: string, id: string) => `folder:${host}:${id}`;
const folderEntry = (folder: IndexedFolder): Entry => ({ id: folderId(folder.host, folder.id), kind: "folder", name: folder.name, folder });
const fileEntry = (file: IndexedFile): Entry => ({ id: `file:${file.key}`, kind: "file", name: file.title, file });

/** The folder a file is in on its host. One the host doesn't list (someone else's, shared with the person) is the top. */
const folderOf = (index: FileIndex, f: IndexedFile) => (f.folder && index.folders.some((d) => d.host === f.host && d.id === f.folder) ? f.folder : "");

/** A folder's folders, then its files. */
export function folderEntries(index: FileIndex, host: string, folder: string, sort: SortBy): Entry[] {
  const folders = index.folders.filter((d) => d.host === host && d.parent === folder).sort((a, b) => byName(a.name, b.name));
  const files = index.files.filter((f) => f.host === host && folderOf(index, f) === folder).sort(fileOrder(sort));
  return [...folders.map(folderEntry), ...files.map(fileEntry)];
}

/** What a place holds. Recents are the last 50 opened here, newest first, whatever the order chosen. */
export function entriesIn(index: FileIndex, trash: TrashedFile[], place: Place, sort: SortBy): Entry[] {
  if (place.at === "folder") return folderEntries(index, place.host, place.folder, sort);
  if (place.at === "trash") return [...trash].sort((a, b) => b.deleted - a.deleted).map((file) => ({ id: `trash:${file.key}`, kind: "trashed", name: file.title, file }));
  if (place.at === "recents") return index.files.filter((f) => f.at !== undefined).sort(fileOrder("date")).slice(0, 50).map(fileEntry);
  return index.files.filter((f) => f.shared).sort(fileOrder(sort)).map(fileEntry);
}

/** Search: the files on every host whose name has `query` in it, best match first. Names only. */
export const findEntries = (index: FileIndex, query: string, sort: SortBy): Entry[] => findByName([...index.files].sort(fileOrder(sort)), query, (f) => f.title).map(fileEntry);

/** The folders from the top of a host down to `folder`. */
export function pathTo(index: FileIndex, host: string, folder: string): IndexedFolder[] {
  const out: IndexedFolder[] = [];
  const seen = new Set<string>();
  for (let at = folder; at && !seen.has(at); ) {
    seen.add(at);
    const d = index.folders.find((x) => x.host === host && x.id === at);
    if (!d) break;
    out.unshift(d);
    at = d.parent;
  }
  return out;
}

export const hostLabel = (index: FileIndex, host: string) => index.hosts.find((h) => h.id === host)?.label ?? host;

/** A place's name: the folder's, or its host's at the top. */
export function placeName(index: FileIndex | undefined, place: Place): string {
  if (place.at !== "folder") return place.at === "recents" ? "Recents" : place.at === "shared" ? "Shared" : "Trash";
  if (!index) return "";
  return place.folder ? (index.folders.find((d) => d.host === place.host && d.id === place.folder)?.name ?? "") : hostLabel(index, place.host);
}

/** The folder a file is shown in. */
export const placeOf = (index: FileIndex, f: IndexedFile): Place => ({ at: "folder", host: f.host, folder: folderOf(index, f) });

/** Where a file is, as a path of names: "Alto cloud › Work › Plans". */
export const whereIs = (index: FileIndex, host: string, folder: string) => [hostLabel(index, host), ...pathTo(index, host, folder).map((d) => d.name)].join(" › ");
export const whereFile = (index: FileIndex, f: IndexedFile) => whereIs(index, f.host, folderOf(index, f));

/** A place that went away (its host signed out, its folder deleted): the nearest one still there. */
export function nearest(index: FileIndex, place: Place): Place {
  if (place.at !== "folder") return place;
  if (!index.hosts.some((h) => h.id === place.host)) return { at: "recents" };
  return place.folder && !index.folders.some((d) => d.host === place.host && d.id === place.folder) ? { ...place, folder: "" } : place;
}

/** Where something on a host may move to: the top and every folder by its path, but never `except` or a folder in it. */
export function moveTargets(index: FileIndex, host: string, except?: string): { value: string; label: string }[] {
  const out = [{ value: "", label: hostLabel(index, host) }];
  for (const d of index.folders.filter((x) => x.host === host)) {
    const path = pathTo(index, host, d.id);
    if (except && path.some((p) => p.id === except)) continue;
    out.push({ value: d.id, label: path.map((p) => p.name).join(" › ") });
  }
  return out.sort((a, b) => (a.value === "" ? -1 : b.value === "" ? 1 : byName(a.label, b.label)));
}

/** Whether the person may rename, move and share a file here: its owner, on a host that keeps names. */
export const ownsFile = (index: FileIndex, f: IndexedFile) => f.role === "owner" && !f.install && !!index.hosts.find((h) => h.id === f.host)?.folders;

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** How a file is shared or stored, beyond its host: "shared with you", or nothing. */
export function sharing(f: IndexedFile): string {
  const how = f.location.startsWith(`${f.hostLabel} · `) ? f.location.slice(f.hostLabel.length + 3) : f.location === f.hostLabel ? "" : f.location;
  return [how, f.openWeb && "open to the web"].filter(Boolean).join(", ");
}

/** How many things a folder holds. */
export function countIn(index: FileIndex, d: IndexedFolder): number {
  return index.folders.filter((x) => x.host === d.host && x.parent === d.id).length + index.files.filter((f) => f.host === d.host && f.folder === d.id).length;
}

export const items = (n: number) => `${n} ${n === 1 ? "item" : "items"}`;

/** Days until a file in Trash goes for good, at least 0. */
export const daysLeft = (purgeAt: number) => Math.max(0, Math.ceil((purgeAt - Date.now()) / 86400_000));
