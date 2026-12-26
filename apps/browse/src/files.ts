// What Browse shows, from alto.files.all(): the places in its sidebar (Library, Recents, Applications, Drafts, Home,
// Files, Shared, Trash, and each host), and what is in one of them. The files are their hosts': a name and a folder are what the host keeps. Never a file's data.
import { alto, type FileIndex, type IndexedFile, type IndexedFolder, type TrashedFile } from "@alto-os/sdk";
import { findByName } from "alto-ui/find";
import { byName, canMove, folderOf, moveTargets as targetsOn, pathTo, sharedHow } from "alto-ui/files";

/** Where the pane is: one of the sidebar's lists, or a folder on a host ("" is the host's top). Library is everything, Home what is on Alto's Home, and Files every host's top as one. */
export type Place = { at: "library" } | { at: "recents" } | { at: "apps" } | { at: "drafts" } | { at: "home" } | { at: "files" } | { at: "shared" } | { at: "trash" } | { at: "folder"; host: string; folder: string };
export type FolderPlace = Extract<Place, { at: "folder" }>;
export type SortBy = "name" | "kind" | "from" | "author" | "category" | "size" | "date";
/** What things are in order of. Sizes and dates run from the largest and the newest; `back`: the other way. */
export interface Order {
  by: SortBy;
  back: boolean;
}

/** An app: one on this device (the shell's `apps`), or one the person could have too (`otherApps`). In no SDK type yet. */
export interface ListedApp {
  /** What alto.files.openInApp() opens it by. */
  key: string;
  did: string;
  name: string;
  icon?: string;
  /** Who it is by, in Alto's words, such as "by example.com ✓". Not from an older shell. */
  by?: string;
  /** Alto checked that its publisher signed it, and that the publisher's name is theirs: the ✓ of `by`. Not from an older shell. */
  verified?: true;
  description?: string;
  version?: string;
  /** The host its build is read from. Not for one kept here whole, or from an older shell. */
  servedBy?: string;
  /** Where it came from: a DID, else in words. Not from an older shell. */
  source?: string;
  /** The store's category for it, null for an app the store doesn't list. Not where the store's list can't be read, or from an older shell. */
  category?: string | null;
  /** Where it is from. Not where the lists can't be read, or from an older shell. */
  from?: From;
  /** When it was added here. Not for one that wasn't. */
  added?: number;
  /** It isn't here: opening it adds it. */
  away?: true;
  /** It isn't here, and has no build to open yet. */
  soon?: true;
  onHome?: true;
  /** It isn't here, and is on the person's Home from another device of theirs. */
  otherDevice?: true;
  /** Home has no icon for it, and none can be put there. */
  tucked?: true;
  /** It can be removed from here. Not from an older shell. */
  drop?: "remove";
  /** It can be forked from here. Not from an older shell. */
  forkable?: true;
  /** Whether it opens on a start page, where a file is picked or made. Not from an older shell. */
  startPage?: boolean;
}
/** The apps here. Undefined from an older shell, which says neither them nor what is on Home. */
export const appsOf = (index: FileIndex) => (index as { apps?: ListedApp[] }).apps;
/** Where an app is from, in the order Applications groups them. "repo": in Alto's repository, and not in the store's catalog yet. */
export type From = "draft" | "catalog" | "repo" | "dev" | "fork" | "file" | "link";
export const FROMS: Record<From, string> = { draft: "Draft", catalog: "Catalog", repo: "Repo", dev: "Dev build", fork: "Fork", file: "File", link: "Link" };
export const fromOf = (entry: Entry): From | undefined => (entry.kind === "draft" ? "draft" : entry.kind === "app" ? entry.app.from : undefined);
/** The store's and the repository's apps, and those on the person's Home from other devices, that aren't here. */
const otherApps = (index: FileIndex) => ((index as { otherApps?: ListedApp[] }).otherApps ?? []).map((app): ListedApp => ({ ...app, away: true }));
/** Whether the lists of them are still being read (the shell's `otherAppsComing`): the ones they bring go after what is there (joining). */
export const othersComing = (index: FileIndex) => (index as { otherAppsComing?: true }).otherAppsComing === true;
/** Whether any of these says where it is from, or may yet: the same lists say it of the apps here. */
export const saysFrom = (index: FileIndex, entries: Entry[]) => !entries.length || othersComing(index) || entries.some(fromOf);
/** Whether an app's icon can be put on Home, or taken off. */
export const homeable = (index: FileIndex, app: ListedApp) => movesAppsHome(index) && !app.tucked && (!app.away || !!app.otherDevice);
/** An app being made here (the shell's `drafts`, in no SDK type yet). */
export interface ListedDraft {
  /** What alto.files.openInApp() opens it by. */
  key: string;
  name: string;
  icon?: string;
  /** When it was last changed. */
  edited: number;
  /** It was added to Alto, so it is among the apps too. */
  added?: true;
}
/** The drafts here. Undefined from an older shell, which doesn't say. */
export const draftsOf = (index: FileIndex) => (index as { drafts?: ListedDraft[] }).drafts;
/** Whether the person has the store (the shell's `store`, in no SDK type yet). */
export const hasStore = (index: FileIndex) => (index as { store?: true }).store === true;
/** Whether Alto's own pages open from here (the shell's `pages`, in no SDK type yet): an older shell has no way to them. */
export const opensPages = (index: FileIndex) => (index as { pages?: true }).pages === true;
/** Whether files from the person's computer can be put here (its `uploads`, in no SDK type yet). */
export const takesUploads = (index: FileIndex) => (index as { uploads?: true }).uploads === true;
/** Puts one there, under `id`, which the two below ask about while it goes. Answers its key. */
export const upload = async (id: string, file: File, host: string, folder: string) =>
  ((await alto.files.openInApp({ upload: id, file, host, folder } as unknown as string)) as unknown as { key: string }).key;
export const uploadShare = async (id: string) => ((await alto.files.openInApp(`uploading:${id}`)) as unknown as { share: number }).share;
export const stopUpload = (id: string) => alto.files.openInApp(`stop-upload:${id}`);
/** Whether Alto's New app dialog opens from here (the shell's `newApp`, in no SDK type yet): an older shell has no way to it. */
export const makesApps = (index: FileIndex) => (index as { newApp?: true }).newApp === true;
/**
 * The account the person is in Alto with, and the host it is on: the Alto cloud's, else the first other host's, whose
 * name may be just that host's address. Null for a guest, undefined while the shell can't say (its `account`, in no SDK type yet).
 */
export const accountIn = (index: FileIndex) => (index as { account?: { name: string; image?: string; host?: string } | null }).account;
/** The same, where it is `host`'s. */
export const accountOn = (index: FileIndex, host: string) => {
  const account = accountIn(index);
  return account?.host === host ? account : undefined;
};
/** Whether the shell takes a file or a folder off Home for Browse (its `offHome`, in no SDK type yet). */
export const takesOffHome = (index: FileIndex) => (index as { offHome?: true }).offHome === true;
/** Whether the shell saves a copy of a file to this device (its `downloads`, in no SDK type yet). */
export const downloadsFiles = (index: FileIndex) => (index as { downloads?: true }).downloads === true;
/** The same for an app (its `appsHome`, in no SDK type yet), which it puts back there too. */
export const movesAppsHome = (index: FileIndex) => (index as { appsHome?: true }).appsHome === true;
/** What the person pinned, by the ids of entries, the oldest first (the shell's `favorites`, in no SDK type yet). Undefined from an older shell, which keeps none. */
export const pinsIn = (index: FileIndex) => (index as { favorites?: string[] }).favorites;
/** `index` with it pinned, or not: what is shown until the shell lists again. */
export const withPin = (index: FileIndex, id: string, on: boolean): FileIndex => ({ ...index, favorites: [...(pinsIn(index) ?? []).filter((x) => x !== id), ...(on ? [id] : [])] }) as FileIndex;
/** Whether the shell opens a file in this page to use (its `opensHere`, in no SDK type yet), and not only to see (seenAt). */
export const opensHere = (index: FileIndex) => (index as { opensHere?: true }).opensHere === true;
/** Whether the shell deletes several files, or removes several apps, after one question (its `several`, in no SDK type yet). */
const dropsSeveral = (index: FileIndex) => (index as { several?: true }).several === true;
/** Whether the shell says what tools an app's files give agents (its `tools`, in no SDK type yet). */
export const saysTools = (index: FileIndex) => (index as { tools?: true }).tools === true;
/** A tool an app's files give agents, as the shell answers it, in no SDK type yet. */
export interface AppTool {
  name: string;
  title?: string;
  description?: string;
  does?: "reads" | "destroys";
}
/** Something an app's files tell agents of as it happens. */
export interface AppEvent {
  name: string;
  description?: string;
}
const toolsRead = new Map<string, AppTool[]>();
const eventsRead = new Map<string, AppEvent[]>();
/** The events of an app, once its tools are read: they come together. */
export const eventsKnown = (app: ListedApp) => eventsRead.get(toolsKey(app)) ?? [];
/** The apps, by the same key, whose tools can't be counted: their build doesn't list them, or they couldn't be read. */
const uncounted = new Set<string>();
/** Whether an app that isn't here has a start page: its build says so, read with its tools. */
const starts = new Map<string, boolean>();
export const startsOn = (app: ListedApp): boolean | undefined => app.startPage ?? starts.get(toolsKey(app));
const toolsReading = new Map<string, Promise<AppTool[]>>();
const toolsKey = (app: ListedApp) => `${app.key} ${app.version ?? ""}`;
export const toolsKnown = (app: ListedApp) => toolsRead.get(toolsKey(app));
/** The tools of an app here, but the one every app has, which only waits for its events. Read once a version. */
export function readTools(app: ListedApp): Promise<AppTool[]> {
  const key = toolsKey(app);
  const read = async () => {
    try {
      const { tools, events, unlisted, startPage } = (await alto.files.openInApp(`tools:${app.key}`)) as unknown as { tools: AppTool[]; events?: AppEvent[]; unlisted?: true; startPage?: boolean };
      if (startPage !== undefined) starts.set(key, startPage);
      const shown = tools.filter((t) => t.name !== "wait_for_events");
      toolsRead.set(key, shown);
      eventsRead.set(key, events ?? []);
      if (unlisted) uncounted.add(key);
      else uncounted.delete(key);
      return shown;
    } catch (e) {
      uncounted.add(key);
      throw e;
    } finally {
      toolsReading.delete(key);
    }
  };
  const reading = toolsReading.get(key) ?? read();
  if (!toolsRead.has(key) && !uncounted.has(key)) toolsReading.set(key, reading);
  return reading;
}
/** How many tools an app gives agents. Undefined until they are read (readTools), null where nothing says. */
export const toolCount = (app: ListedApp): number | null | undefined => (uncounted.has(toolsKey(app)) ? null : toolsKnown(app)?.length);
/** What the shell last said of an app, each once it was asked, for a table's columns and what they filter by. Null where it couldn't be read. */
interface Said {
  permissions: AppPermission[];
  connections: AppConnection[];
  dependencies: { name: string; version: string }[] | "unlisted";
  updates: AppUpdates;
  publisher: { verified?: boolean };
}
export type Told = keyof Said;
const said = new Map<string, unknown>();
const hearers = new Set<() => void>();
/** Calls back as more is said of an app, until the function it gives is called. */
export const onSaid = (heard: () => void) => (hearers.add(heard), () => void hearers.delete(heard));
const saidKey = (what: Told, app: ListedApp) => `${what} ${toolsKey(app)}`;
export const saidOf = <W extends Told>(what: W, app: ListedApp) => said.get(saidKey(what, app)) as Said[W] | null | undefined;
function hear<W extends Told>(what: W, app: ListedApp, now: Said[W] | null) {
  said.set(saidKey(what, app), now);
  hearers.forEach((heard) => heard());
}
/** Asks for one, and keeps the answer: a try that fails leaves the last one. */
async function keepSaid<W extends Told>(what: W, app: ListedApp, answer: Promise<Said[W]>): Promise<Said[W]> {
  try {
    const now = await answer;
    hear(what, app, now);
    return now;
  } catch (e) {
    if (!saidOf(what, app)) hear(what, app, null);
    throw e;
  }
}
/** Whether the shell says it of any app. */
export const says = (what: Told, index: FileIndex) => (index as { [what in Told]?: true })[what] === true;
/** Whether it can be said of this one: an app with no build says nothing, and one that isn't here gets no updates. Whether its publisher is checked is asked only of that one: one here says so itself. */
export const canSay = (what: Told, app: ListedApp) => !app.soon && (what === "updates" ? !app.away : what !== "publisher" || !!app.away);
const askings = new Map<string, Promise<unknown>>();
/** Asks it for a table, once at a time. */
export function askFor(what: Told, app: ListedApp): Promise<unknown> {
  const key = saidKey(what, app);
  const asking = askings.get(key) ?? (what === "permissions" ? permissionsOf(app, "brief") : what === "connections" ? connectionsOf(app) : what === "dependencies" ? dependenciesOf(app) : what === "publisher" ? publisherOf(app) : updatesOf(app, "read")).catch(() => {}).finally(() => askings.delete(key));
  askings.set(key, asking);
  return asking;
}

/** How an app gets its updates, as the shell answers it, in no SDK type yet. With no `mode` it gets none. */
export interface AppUpdates {
  mode?: "auto" | "ask" | "off";
  /** What needs the person's attention, in Alto's words. */
  status?: string;
  /** Why the last check or install failed: the `status` too, where there is nothing else to say. */
  error?: string;
  /** The build there is to install. */
  available?: string;
  lastCheck?: number;
  updated?: { to: string; from?: string; at: number };
  feed?: string;
  /** The channel followed, "custom" for a feed of the person's own, and the ones there are. */
  channel?: string;
  channels?: string[];
}
/** Reads them, after checking for one, installing it, or choosing how they are installed or where they come from. */
export const updatesOf = (app: ListedApp, op: "read" | "check" | "install" | NonNullable<AppUpdates["mode"]> | `channel=${string}` | `feed=${string}`) =>
  keepSaid("updates", app, (alto.files.openInApp(`updates:${op}:${app.key}`) as unknown as Promise<{ updates: AppUpdates }>).then((a) => a.updates));

/** Something an app may use, as the shell answers it, in no SDK type yet. */
export interface AppPermission {
  /** What it is taken back by. */
  cap: string;
  name: string;
  detail: string;
  state: "granted" | "denied" | "asks" | "unread";
  /** AI's, once allowed: its daily limit (null: none), what it spent today where that is known, and the limits there are to pick beside an amount of one's own. */
  spend?: { limit: number | null; label: string; spent?: string; choices: { limit: number | null; label: string }[] };
}
/** Reads them ("brief" without what AI spent, for a table), after taking one back: "off" for good, "ask" until its next use, or after setting AI's "limit", in dollars a day. Allowing one is Alto's own to ask. */
export const permissionsOf = (app: ListedApp, op: "read" | "brief" | `off=${string}` | `ask=${string}` | `limit=${number | "none"}`) =>
  keepSaid("permissions", app, (alto.files.openInApp(`permissions:${op}:${app.key}`) as unknown as Promise<{ permissions: AppPermission[] }>).then((a) => a.permissions));

/** Something outside itself that an app uses, as the shell answers it, in no SDK type yet. */
export interface AppConnection {
  kind: "app" | "github" | "atproto" | "server" | "site";
  name: string;
  /** What it is to the app, or whose account it is. */
  detail: string;
  /** An app's: its key in the listing, and its icon. */
  key?: string;
  icon?: string;
}
export const connectionsOf = (app: ListedApp) => keepSaid("connections", app, (alto.files.openInApp(`connections:${app.key}`) as unknown as Promise<{ connections: AppConnection[] }>).then((a) => a.connections));

/** The packages an app's build lists, as the shell answers it, in no SDK type yet. "unlisted": its build has no list. */
export const dependenciesOf = (app: ListedApp) =>
  keepSaid("dependencies", app, (alto.files.openInApp(`dependencies:${app.key}`) as unknown as Promise<{ dependencies?: { name: string; version: string }[] }>).then((a) => a.dependencies ?? "unlisted"));

/** Has Alto check that the publisher of an app that isn't here signed it. */
const publisherOf = (app: ListedApp) => keepSaid("publisher", app, alto.files.openInApp(`publisher:${app.key}`) as unknown as Promise<{ verified?: boolean }>);
/** Whether Alto checked that its publisher signed it, and that the publisher's name is theirs. */
export const isVerified = (app: ListedApp) => !!(app.verified || saidOf("publisher", app)?.verified);

/** Whether an app has a sandbox (the shell's `sandbox`, in no SDK type yet): a copy to try, and its code. */
export const hasSandbox = (app: ListedApp) => (app as { sandbox?: true }).sandbox === true;
/** Whether there is a copy of it to try: on this device, or for an app whose files are in the cloud alone, on a temporary file there (`cloud`), which only someone signed in has (`signIn`: once they are). */
export interface Tries {
  preview: boolean;
  cloud?: true;
  signIn?: true;
}
export const readTries = async (app: ListedApp) => (await alto.files.openInApp(`sandbox:${app.key}`)) as unknown as Tries;
/** A file of an app's build: its `text`, or a small picture or font as a data: address (`image`, `font`), or none of them. */
export interface CodeFile {
  path: string;
  size: number;
  text?: string;
  image?: string;
  font?: string;
}
export const readCode = async (app: ListedApp) => ((await alto.files.openInApp(`code:${app.key}`)) as unknown as { files: CodeFile[] }).files;

/** "add_slide" as "Add slide", and "newGame" as "New game". */
export const toolName = (t: { name: string; title?: string }) =>
  t.title ??
  t.name
    .replace(/([a-z])([A-Z])/g, (_, a: string, b: string) => `${a} ${b.toLowerCase()}`)
    .replace(/[_-]+/g, " ")
    .replace(/^./, (c) => c.toUpperCase());
/** The first sentence of what it says of itself: the rest is for agents. */
export const toolWords = (t: { description?: string }) => t.description?.replace(/`/g, "").split(/(?<=\.)\s|: |\s\(/)[0]!.replace(/\.$/, "");

/** Whether a location can be added from here (the shell's `newLocation`, in no SDK type yet). */
export const addsLocations = (index: FileIndex) => (index as { newLocation?: true }).newLocation === true;
/** Whether the shell says a thing is on Home (its `onHome`, in no SDK type yet). */
export const onHome = (thing: object) => (thing as { onHome?: true }).onHome === true;

/** One thing in the pane. Its id is its place in the selection. */
export type Entry =
  /** A host, as the folder that is its top. */
  | { id: string; kind: "location"; name: string; folder: IndexedFolder }
  | { id: string; kind: "folder"; name: string; folder: IndexedFolder }
  | { id: string; kind: "app"; name: string; app: ListedApp }
  | { id: string; kind: "draft"; name: string; draft: ListedDraft }
  | { id: string; kind: "file"; name: string; file: IndexedFile }
  | { id: string; kind: "trashed"; name: string; file: TrashedFile };

export type FileEntry = Extract<Entry, { kind: "file" }>;

export const samePlace = (a: Place, b: Place) => a.at === b.at && (a.at !== "folder" || (b.at === "folder" && a.host === b.host && a.folder === b.folder));


/** A folder's id in the selection, or its host's, for the top. */
export const folderId = (host: string, id: string) => (id ? `folder:${host}:${id}` : `location:${host}`);
const locationEntries = (index: FileIndex) => index.hosts.map((h): Entry => ({ id: folderId(h.id, ""), kind: "location", name: h.label, folder: { id: "", host: h.id, name: h.label, parent: "" } }));
const folderEntry = (folder: IndexedFolder): Entry => ({ id: folderId(folder.host, folder.id), kind: "folder", name: folder.name, folder });
/**
 * What the shell says of a host whose files aren't all in the index: it is still being asked ("loading"), or it couldn't
 * be. Undefined for one that answered, and from a shell that says nothing of it (it waits for every host).
 */
export const stateOf = (index: FileIndex, host: string) => (index.hosts.find((h) => h.id === host) as { state?: "loading" | "unreachable" } | undefined)?.state;
export const hostsThat = (index: FileIndex, state: "loading" | "unreachable") => index.hosts.filter((h) => stateOf(index, h.id) === state);

/** Whether who is in the shared files is still being asked (the shell's `peopleComing`, in no SDK type yet): the files are all here. */
export const peopleComing = (index: FileIndex) => (index as { peopleComing?: true }).peopleComing === true;

/** The same for what a place, or a search, shows: a folder's host alone, else every host. Recents, the apps and the drafts are this device's own. */
export const missingFrom = (index: FileIndex, place: Place, query: string, state: "loading" | "unreachable") => hostsThat(index, state).filter((h) => shows(place, query, h.id));
const shows = (place: Place, query: string, host: string) => !!query || (place.at === "folder" ? host === place.host : place.at === "trash" ? host === "cloud" : place.at !== "recents" && place.at !== "apps" && place.at !== "drafts");

/**
 * What of the Alto cloud isn't in the index while the rest is (the shell's, in no SDK type yet): the apps, by DID, whose store
 * is still being asked (`filesComing`), and the ones whose store didn't answer (`silentDids`). `kept`: the hosts still being asked whose files were all here before.
 */
type CloudParts = { filesComing?: string[]; silentDids?: string[]; kept?: string[] };
const partsOf = (index: FileIndex) => index as CloudParts;
export const filesComing = (index: FileIndex) => partsOf(index).filesComing ?? [];
const silentDids = (index: FileIndex) => partsOf(index).silentDids ?? [];
/** The cloud's apps that didn't answer, in words: "Canvas and 1 other app". Undefined when all did. */
export function silentApps(index: FileIndex): string | undefined {
  const dids = silentDids(index);
  const names = (appsOf(index) ?? []).filter((a) => dids.includes(a.did)).map((a) => a.name);
  const others = dids.length - names.length;
  return dids.length ? new Intl.ListFormat("en").format([...names, ...(others > 0 ? [`${others} ${names.length ? "other " : ""}${others > 1 ? "apps" : "app"}`] : [])]) : undefined;
}

/** Whether a host's files were all here when it was last asked, or are now. */
const isWhole = (index: FileIndex, host: string) => partsOf(index).kept?.includes(host) || (!stateOf(index, host) && !(host === "cloud" && filesComing(index).length));
const isAsked = (index: FileIndex, host: string) => stateOf(index, host) === "loading" || (host === "cloud" && filesComing(index).length > 0);

/** The hosts of what a place, or a search, shows that may have more than is here: it isn't empty, nor to be counted. One asked again keeps its files till it answers (keepingWhile). */
export const awaited = (index: FileIndex, place: Place, query: string) => index.hosts.filter((h) => isAsked(index, h.id) && !isWhole(index, h.id) && shows(place, query, h.id));
/** Whether all there is on a host is here to be counted. */
export function isCounted(index: FileIndex, host: string): boolean {
  const place: Place = { at: "folder", host, folder: "" };
  return !awaited(index, place, "").length && !unlisted(index, place, "");
}

/** What the shell says with what is in Trash when some of it couldn't be read (on the array itself, in no SDK type yet). */
export const trashUnread = (trash: TrashedFile[]) => (trash as { sessionsUnread?: string }).sessionsUnread;

/** What to say of the files that couldn't be listed of what a place, or a search, shows. Undefined when none. */
export function unlisted(index: FileIndex, place: Place, query: string): string | undefined {
  const hosts = missingFrom(index, place, query, "unreachable").map((h) => h.label);
  const apps = shows(place, query, "cloud") && place.at !== "trash" ? silentApps(index) : undefined;
  if (!hosts.length) return apps && `Couldn't list the files of ${apps}.`;
  return `Couldn't list the files on ${new Intl.ListFormat("en").format(hosts)}${apps ? `, nor those of ${apps}` : ""}.`;
}

/** The same two for one app's files, wherever each is: whether some may still come, and what to say of those that couldn't be listed. */
export const appAwaited = (index: FileIndex, did: string) =>
  index.hosts.some((h) => !isWhole(index, h.id) && (stateOf(index, h.id) === "loading" || (h.id === "cloud" && filesComing(index).includes(did))));
export function appUnlisted(index: FileIndex, did: string): string | undefined {
  const hosts = hostsThat(index, "unreachable").map((h) => h.label);
  if (hosts.length) return `Couldn't list the files on ${new Intl.ListFormat("en").format(hosts)}.`;
  return silentDids(index).includes(did) ? "Couldn't list its files." : undefined;
}

/** `next`, with what was listed before (`was`) of the hosts, and of the cloud's apps, still being asked again: their files stay until they have answered or been given up on. */
export function keepingWhile(next: FileIndex, was: FileIndex | undefined): FileIndex {
  if (!was) return next;
  const asked = new Set(hostsThat(next, "loading").map((h) => h.id));
  const coming = filesComing(next);
  // One that didn't answer before still hasn't while it is asked again.
  const silent = [...new Set([...silentDids(next), ...silentDids(was).filter((did) => coming.includes(did) || asked.has("cloud"))])];
  if (!asked.size && !coming.length) return next;
  const files = was.files.filter((f) => asked.has(f.host) || (f.host === "cloud" && coming.includes(f.app.did)));
  const keys = new Set(files.map((f) => f.key));
  const kept = next.hosts.map((h) => h.id).filter((h) => isAsked(next, h) && isWhole(was, h));
  return {
    ...next,
    silentDids: silent,
    ...(kept.length ? { kept } : {}),
    files: [...next.files.filter((f) => !keys.has(f.key)), ...files],
    folders: [...next.folders.filter((d) => !asked.has(d.host)), ...was.folders.filter((d) => asked.has(d.host))],
  } as FileIndex;
}

/** What came late while the person looked, by its id, and with which answer. On the index as Browse keeps it. */
const cameOf = (index: FileIndex) => (index as { came?: ReadonlyMap<string, number> }).came;
/** Whether some host, or an app's store, is still being asked for its files. */
export const isComing = (index: FileIndex) => hostsThat(index, "loading").length > 0 || filesComing(index).length > 0;
/** Whether every host and every app's store answered: what isn't in the index then is gone. */
export const allAnswered = (index: FileIndex) => !isComing(index) && !hostsThat(index, "unreachable").length && !silentDids(index).length;
/** Whether what a host has, of one app in the cloud, wasn't in the index: it was still being asked for, or didn't answer. Not one asked again, whose files stayed (`kept`). */
function lacked(index: FileIndex, host: string, did?: string): boolean {
  const kept = partsOf(index).kept?.includes(host);
  if (!kept && stateOf(index, host)) return true;
  return host === "cloud" && did !== undefined && (silentDids(index).includes(did) || (!kept && filesComing(index).includes(did)));
}

/** What the person made here themselves, which is never late, until it is listed (unlistedOf): by id, a copy by its app and the name it got, and a new file by when it was opened. */
export interface Made {
  ids: string[];
  copies: { did: string; title: string }[];
  since: number;
}
/** A copy goes on the Alto cloud. */
const isCopy = (f: IndexedFile, { did, title }: Made["copies"][number]) => f.host === "cloud" && f.app.did === did && f.title === title;
/** What of `made` isn't in `index` yet. What is has its place, and is like any other once its host drops out and comes back. */
export const unlistedOf = (made: Made, index: FileIndex): Made => ({
  ...made,
  ids: made.ids.filter((id) => !entryOf(index, id)),
  copies: made.copies.filter((c) => !index.files.some((f) => isCopy(f, c))),
});

/**
 * `next`, which knows what of it came late: a file or folder whose own host, or app's store, wasn't in what the person looks at
 * (`was`), and the apps that aren't here, while their lists were still being read. Those go after what is there already, whatever the order (inOrder), so nothing on the page moves, and stay there
 * until the list is put in order again (settled). Anything else new goes to its place at once.
 */
export function joining(next: FileIndex, was: FileIndex | undefined, made: Made): FileIndex {
  if (!was) return next;
  const seen = new Set([...otherApps(was).map((a) => a.key), ...was.folders.map((d) => folderId(d.host, d.id)), ...was.files.map((f) => `file:${f.key}`)]);
  const late = [
    ...(othersComing(was) ? otherApps(next).map((a) => a.key) : []),
    ...next.folders.filter((d) => lacked(was, d.host)).map((d) => folderId(d.host, d.id)),
    ...next.files.filter((f) => lacked(was, f.host, f.app.did) && !made.copies.some((c) => isCopy(f, c)) && !((f.at ?? 0) >= made.since)).map((f) => `file:${f.key}`),
  ].filter((id) => !seen.has(id) && !made.ids.includes(id));
  const had = cameOf(was);
  if (!had && !late.length) return next;
  const answer = Math.max(0, ...(had?.values() ?? [])) + 1;
  return { ...next, came: new Map([...(had ?? []), ...late.map((id) => [id, answer] as const)]) } as FileIndex;
}
/** `index` all in the order chosen: the person went somewhere, chose an order, or it is read again. */
export function settled(index: FileIndex | undefined): FileIndex | undefined {
  if (!index || !cameOf(index)) return index;
  const { came: _, ...rest } = index as FileIndex & { came?: unknown };
  return rest;
}

/** Whether a host keeps a folder's color and icon (the shell's `looks`, in no SDK type yet): an older shell drops them. */
export const keepsLooks = (index: FileIndex, host: string) => (index.hosts.find((h) => h.id === host) as { looks?: true } | undefined)?.looks === true;

/** Whether it is an app that isn't here. */
export const isAway = (entry: Entry): boolean => entry.kind === "app" && !!entry.app.away;
const fileEntry = (file: IndexedFile): Entry => ({ id: `file:${file.key}`, kind: "file", name: file.title, file });
const appEntry = (app: ListedApp): Entry => ({ id: app.key, kind: "app", name: app.name, app });
/** The apps here. */
export const appEntries = (index: FileIndex) => (appsOf(index) ?? []).map(appEntry);
const otherEntries = (index: FileIndex) => otherApps(index).map(appEntry);
/** Every app there is: the ones here, the drafts not among them, and the rest of the store's and the repository's. */
const everyApp = (index: FileIndex) => [...appEntries(index), ...draftEntries(index).filter((e) => e.kind === "draft" && !e.draft.added), ...otherEntries(index)];
const draftEntries = (index: FileIndex) => (draftsOf(index) ?? []).map((draft): Entry => ({ id: draft.key, kind: "draft", name: draft.name, draft }));
/** How many files an app has. */
export const filesOf = (index: FileIndex, app: ListedApp) => index.files.filter((f) => f.app.did === app.did).length;
/** The files of an app, wherever each is, the last opened first. */
export const appFiles = (index: FileIndex, app: ListedApp) => inOrder(index, index.files.filter((f) => f.app.did === app.did).map(fileEntry), { by: "date", back: false });

/** What a folder holds. */
const folderEntries = (index: FileIndex, host: string, folder: string): Entry[] => [
  ...index.folders.filter((d) => d.host === host && d.parent === folder).map(folderEntry),
  ...index.files.filter((f) => f.host === host && folderOf(index, f) === folder).map(fileEntry),
];
export const folderInOrder = (index: FileIndex, host: string, folder: string, order: Order) => inOrder(index, folderEntries(index, host, folder), order);

/** What a place holds, in no order (inOrder). Library is every location, folder, app, draft and file, wherever each is. Recents are the last 50 opened here. */
export function entriesIn(index: FileIndex, trash: TrashedFile[], place: Place): Entry[] {
  if (place.at === "folder") return folderEntries(index, place.host, place.folder);
  if (place.at === "library") return [...locationEntries(index), ...index.folders.map(folderEntry), ...appEntries(index), ...draftEntries(index), ...index.files.map(fileEntry)];
  if (place.at === "apps") return everyApp(index);
  if (place.at === "drafts") return draftEntries(index);
  if (place.at === "home") return [...index.folders.filter(onHome).map(folderEntry), ...[...(appsOf(index) ?? []), ...otherApps(index)].filter(onHome).map(appEntry), ...index.files.filter(onHome).map(fileEntry)];
  if (place.at === "files") return [...index.folders.filter((d) => !d.parent).map(folderEntry), ...index.files.filter((f) => !folderOf(index, f)).map(fileEntry)];
  if (place.at === "trash") return trash.map((file) => ({ id: `trash:${file.key}`, kind: "trashed", name: file.title, file }));
  if (place.at === "recents") return index.files.filter((f) => f.at !== undefined).sort((a, b) => b.at! - a.at!).slice(0, 50).map(fileEntry);
  return index.files.filter((f) => f.shared).map(fileEntry);
}

// --- Their order

/** Whether there is more among these than files. */
const mixes = (entries: Entry[]) => entries.some((e) => !("file" in e));

/** Whether apps are listed there, so a table has a column for what is said of them. */
export const listsApps = (place: Place, query: string) => !!query || place.at === "library" || place.at === "home" || place.at === "apps";

/** The orders to choose from in a place, or for what a search found, by the words its list has over its columns, and which way each runs. `entries`: everything in the place, before any filter, or a filter could take the order in use out of the menu. */
export function sortsOf(index: FileIndex | undefined, place: Place, query: string, entries: Entry[]): { value: SortBy; label: string; ways: [string, string] }[] {
  const name = { value: "name" as const, label: "Name", ways: AZ };
  const ways: [string, string] = [place.at === "library" ? "Locations first" : "Folders first", "Files first"];
  // Where there are only files, a file's kind is the app it is of.
  const kind = { value: "kind" as const, label: "Kind", ways: mixes(entries) ? ways : AZ };
  // What only an app has: anything else comes after them.
  const ofApps = listsApps(place, query)
    ? [
        ...(!index || saysFrom(index, entries) ? [{ value: "from" as const, label: "Source", ways: ["Drafts first", "Drafts last"] as [string, string] }] : []),
        { value: "author" as const, label: "Author", ways: AZ },
        { value: "category" as const, label: "Category", ways: AZ },
      ]
    : [];
  if (place.at === "apps" && !query) return [name, ...ofApps, { value: "size", label: "Files", ways: ["Most first", "Fewest first"] }, { value: "date", label: "Added", ways: DATES }];
  if (place.at === "drafts" && !query) return [name, { value: "date", label: "Edited", ways: DATES }];
  if (place.at === "trash" && !query) return [name, kind, { value: "date", label: "Deleted", ways: DATES }];
  return [name, kind, ...ofApps, { value: "size", label: "Size", ways: ["Largest first", "Smallest first"] }, { value: "date", label: "Opened", ways: DATES }];
}
const AZ: [string, string] = ["A to Z", "Z to A"];
const DATES: [string, string] = ["Newest first", "Oldest first"];

/** The places that are about what was last, so they start from the newest and keep an order of their own. */
export const isTimed = (place: Place) => place.at === "recents" || place.at === "drafts" || place.at === "trash";

/** Who an app is by, without Alto's ✓. */
export const authorIn = (entry: Entry) => (entry.kind === "app" ? entry.app.by?.replace(/^by /, "").replace(/ ✓$/, "") : entry.kind === "draft" ? "You" : undefined);
export const categoryOf = (entry: Entry) => (entry.kind === "app" ? (entry.app.category ?? undefined) : undefined);
/** How an app stands with its updates, in a word or two. */
export const updateWord = (u: AppUpdates) => (!u.mode ? "None" : u.available ? "Update ready" : u.error ? "Check failed" : u.status || u.lastCheck ? "Up to date" : "Not checked yet");

const RANK = { location: 0, folder: 1, app: 2, draft: 3, file: 4, trashed: 4 };
/** What a thing's order goes by, where that is a number: its size, how much it holds, or when. Undefined when nothing says. */
function amountOf(index: FileIndex, entry: Entry, by: SortBy): number | undefined {
  if (by === "size") return "folder" in entry ? countIn(index, entry.folder) : entry.kind === "app" ? filesOf(index, entry.app) : entry.kind === "file" ? entry.file.size : undefined;
  if (by === "date") return entry.kind === "app" ? entry.app.added : entry.kind === "draft" ? entry.draft.edited : entry.kind === "file" ? entry.file.at : entry.kind === "trashed" ? entry.file.deleted : undefined;
  return undefined;
}
/**
 * Things in the order chosen. By kind they are locations, folders, apps, drafts, then files; by size too, as how much a folder holds is no
 * size to a file's. What it says nothing of comes last either way, and a tie goes by name. What came late is after all of it (joining).
 */
export function inOrder(index: FileIndex, entries: Entry[], { by, back }: Order): Entry[] {
  const way = back ? -1 : 1;
  const parts = by === "kind" ? way : by === "size" ? 1 : 0;
  const froms = Object.keys(FROMS);
  const from = (e: Entry) => (by === "from" && fromOf(e) ? froms.indexOf(fromOf(e)!) : undefined);
  const came = cameOf(index);
  const late = (e: Entry) => came?.get(e.id) ?? 0;
  const word = (e: Entry) => (by === "author" ? authorIn(e) : by === "category" ? categoryOf(e) : undefined);
  /** By something of its own: what has none is last either way. */
  const known = <T>(a: T | undefined, b: T | undefined, compare: (a: T, b: T) => number) => (a === b ? 0 : a === undefined ? 1 : b === undefined ? -1 : compare(a, b) * way);
  const kind = (e: Entry) => (by === "kind" && (e.kind === "file" || e.kind === "trashed") ? e.file.app.name : "");
  return entries
    .map((entry) => ({ entry, amount: amountOf(index, entry, by) }))
    .sort(({ entry: a, amount: x }, { entry: b, amount: y }) => {
      const rank = RANK[a.kind] - RANK[b.kind];
      return late(a) - late(b) || rank * parts || known(from(a), from(b), (m, n) => m - n) || (by === "from" ? rank : 0) || known(word(a), word(b), byName) || known(x, y, (m, n) => n - m) || byName(kind(a), kind(b)) * way || byName(a.name, b.name) * (by === "name" ? way : 1) || rank || a.id.localeCompare(b.id);
    })
    .map(({ entry }) => entry);
}

// --- What a filter lets through

export type FilterBy = "kind" | "from" | "author" | "category" | "permissions" | "connections" | "updates" | "app" | "host" | "home" | "start" | "tools" | "role" | "people" | "sharing" | "by" | "date" | "size";
/** What was chosen of each thing there is to filter by. One of them is enough; with nothing chosen, everything is. */
export type Filter = { [by in FilterBy]?: string[] };
export const NO_FILTER: Filter = {};
export const filters = (f: Filter) => Object.values(f).some((chosen) => chosen.length > 0);

export interface Choice {
  value: string;
  label: string;
  icon?: string;
  /** It is a person, who is shown by their picture or their initials. */
  person?: { name: string; image?: string };
}
/** Something to filter by. `of`: what it says of a thing, nothing where it has nothing to say. `order`: its choices', else they go by name. */
export interface Facet {
  by: FilterBy;
  label: string;
  of: (entry: Entry) => Choice[];
  order?: string[];
}
const say = (...labels: (string | false | undefined)[]): Choice[] => labels.flatMap((label) => (label ? [{ value: label, label }] : []));

const KINDS = { location: "Locations", folder: "Folders", app: "Applications", draft: "Drafts", file: "Files", trashed: "Files" };
export const ROLES = { owner: "Owner", editor: "Can edit", viewer: "Can view" };
const SHARING = { none: "Only you", people: "Shared with people", link: "Shared by link", web: "Open to the web" };
const SIZES = ["Under 10 KB", "10 to 100 KB", "100 KB to 1 MB", "Over 1 MB"];
const HOME = ["On Home", "Not on Home"];
const START = ["Has a start page", "No start page"];
const TOOLS = ["Has tools", "No tools"];

/** What a file's role is: its host's word, and the person's own on this device. */
export const roleOf = (f: IndexedFile) => f.role ?? (f.host === "device" ? "owner" : undefined);
/** How it is shared. `named`: with people and by link alone, where the web has a word of its own. */
export function sharingOf(f: IndexedFile, named = false): Choice[] {
  const link = hasLink(f);
  // One shared with nobody named and by no link is shared all the same: its host says so and no more.
  const people = (peopleIn(f)?.count ?? 0) > 1 || (!!f.role && f.role !== "owner") || (!!f.shared && !link);
  // Only its host's word makes it theirs alone: a cloud file its app hasn't listed says nothing of who is in it.
  const listed = f.host === "device" || f.role !== undefined;
  return say(listed && !people && !link && !f.openWeb && SHARING.none, people && SHARING.people, link && SHARING.link, !named && f.openWeb && SHARING.web);
}
/** Why nothing is known of how a file is shared: its app or its host hasn't answered, or none lists it any more. */
export const sharingUnknown = (index: FileIndex, f: IndexedFile) =>
  stateOf(index, f.host) || (f.host === "cloud" && (filesComing(index).includes(f.app.did) || silentDids(index).includes(f.app.did))) ? "Not known: its app hasn't answered" : "Not known";
/** Whose a file shared with the person is. */
const sharerOf = (f: IndexedFile) => peopleIn(f)?.people.find((p) => p.role === "owner" && !p.you)?.name;
const sizeIn = (bytes: number) => SIZES[bytes < 10 * 1024 ? 0 : bytes < 100 * 1024 ? 1 : bytes < 1024 * 1024 ? 2 : 3];

/** All there is to filter by, the same in every place, in the order it is shown. Only the date is another: when an app was added, a draft edited, or a file deleted. */
export function facetsOf(index: FileIndex, place: Place, query: string): Facet[] {
  const at = query ? "library" : place.at;
  const apps = listsApps(place, query);
  const ofFile = (what: (f: IndexedFile) => Choice[]) => (e: Entry) => (e.kind === "file" ? what(e.file) : []);
  const ofApp =
    <W extends Told>(what: W, choices: (now: Said[W]) => Choice[]) =>
    (e: Entry) => {
      const now = apps && e.kind === "app" ? saidOf(what, e.app) : undefined;
      return now ? choices(now) : [];
    };
  const names = (all: { name: string }[], none: string) => say(...(all.length ? all.map((one) => one.name) : [none]));
  return [
    { by: "kind", label: "Kind", order: Object.values(KINDS), of: (e) => say(KINDS[e.kind]) },
    { by: "from", label: "Source", order: Object.values(FROMS), of: (e) => (apps ? say(fromOf(e) && FROMS[fromOf(e)!]) : []) },
    { by: "author", label: "Author", of: (e) => (apps ? say(authorIn(e)) : []) },
    { by: "category", label: "Category", of: (e) => (apps ? say(categoryOf(e)) : []) },
    { by: "permissions", label: "Permissions", of: ofApp("permissions", (all) => names(all, "No permissions")) },
    { by: "connections", label: "Connections", of: ofApp("connections", (all) => names(all, "No connections")) },
    { by: "updates", label: "Updates", of: ofApp("updates", (u) => say(updateWord(u))) },
    { by: "app", label: "App", of: (e) => (e.kind === "file" || e.kind === "trashed" ? [{ value: e.file.app.did, label: e.file.app.name, icon: e.file.app.icon }] : []) },
    {
      by: "host",
      label: "Location",
      order: index.hosts.map((h) => h.id),
      of: (e) => {
        // What is in one, not the location itself.
        const host = e.kind === "folder" ? e.folder.host : "file" in e ? e.file.host : undefined;
        return host === undefined ? [] : [{ value: host, label: hostLabel(index, host) }];
      },
    },
    { by: "home", label: "Home", order: HOME, of: (e) => (e.kind === "trashed" || e.kind === "location" || e.kind === "draft" || (e.kind === "app" && e.app.away && !e.app.otherDevice) || !appsOf(index) ? [] : say(onHome(e.kind === "folder" ? e.folder : e.kind === "app" ? e.app : e.file) ? HOME[0] : HOME[1])) },
    { by: "start", label: "Start page", order: START, of: (e) => (e.kind === "app" && startsOn(e.app) !== undefined ? say(START[startsOn(e.app) ? 0 : 1]) : []) },
    { by: "tools", label: "Tools", order: TOOLS, of: (e) => (e.kind === "app" && typeof toolCount(e.app) === "number" ? say(TOOLS[toolCount(e.app) ? 0 : 1]) : []) },
    // The folders listed are the person's own.
    { by: "role", label: "Role", order: Object.values(ROLES), of: (e) => (e.kind === "folder" ? say(ROLES.owner) : ofFile((f) => say(ROLES[roleOf(f)!]))(e)) },
    // By name: a file says no more of who somebody is.
    { by: "people", label: "People", of: ofFile((f) => (peopleIn(f)?.people ?? []).map(({ name, image, you }) => ({ value: name, label: you ? `${name} (you)` : name, person: { name, image } }))) },
    { by: "sharing", label: "Sharing", order: Object.values(SHARING), of: ofFile(sharingOf) },
    { by: "by", label: "Shared by", of: ofFile((f) => say(sharerOf(f))) },
    {
      by: "date",
      label: at === "apps" ? "Added" : at === "drafts" ? "Edited" : at === "trash" ? "Deleted" : "Opened",
      order: DAYS,
      of: (e) => (e.kind === "file" ? say(daysOf(e.file.at)) : e.kind === "trashed" ? say(daysOf(e.file.deleted)) : e.kind === "app" && at === "apps" ? say(e.app.added === undefined ? NOT_ADDED : daysOf(e.app.added)) : e.kind === "draft" && at === "drafts" ? say(daysOf(e.draft.edited)) : []),
    },
    { by: "size", label: "Size", order: SIZES, of: ofFile((f) => (f.size === undefined ? [] : say(sizeIn(f.size)))) },
  ];
}

export const passes = (facets: Facet[], filter: Filter, entry: Entry) =>
  facets.every(({ by, of }) => !filter[by]?.length || of(entry).some((c) => filter[by]!.includes(c.value)));

export interface Choices extends Pick<Facet, "by" | "label"> {
  choices: Choice[];
  /** Whether it tells some of what is here from the rest. */
  tells: boolean;
}
/** What there is to choose from among these. */
export function choicesIn(facets: Facet[], entries: Entry[]): Choices[] {
  return facets.map(({ by, label, of, order }) => {
    const said = entries.map(of);
    const choices = [...new Map(said.flat().map((c) => [c.value, c])).values()];
    choices.sort((a, b) => (order ? order.indexOf(a.value) - order.indexOf(b.value) : byName(a.label, b.label)));
    return { by, label, choices, tells: choices.length > 1 || (choices.length === 1 && said.some((c) => !c.length)) };
  });
}

/** Whether what is shown comes from folders everywhere, so where each file is says more than what it is. */
export const gathers = (place: Place, query: string) => !!query || place.at === "library" || place.at === "recents" || place.at === "shared";

const NEVER = "Not opened on this device";
const NOT_ADDED = "Not added";
const DAYS = ["Today", "Previous 7 days", "Previous 30 days", "Earlier", NEVER, NOT_ADDED];
/** The days a date is in, by the calendar. No "Yesterday": ago() counts hours, and would say it of another day at times. */
function daysOf(at: number | undefined): string {
  if (at === undefined) return NEVER;
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 86400_000);
  return DAYS[days <= 0 ? 0 : days <= 7 ? 1 : days <= 30 ? 2 : 3]!;
}

/** Things in order of `by`, in the groups it makes, each with its name: the kinds, or the days. Any other order has none. Files alone are of one kind, so theirs are the apps they are of. */
export function groupsOf(index: FileIndex, entries: Entry[], by: SortBy): { label?: string; entries: Entry[] }[] {
  if (by !== "kind" && by !== "date" && by !== "from") return [{ entries }];
  const groups = new Map<string, Entry[]>();
  const mixed = mixes(entries);
  for (const entry of entries) {
    const at = amountOf(index, entry, "date");
    const label = by === "from" ? (fromOf(entry) ? FROMS[fromOf(entry)!] : entry.kind === "app" ? "Not known" : KINDS[entry.kind]) : by === "date" ? (isAway(entry) ? NOT_ADDED : at === undefined ? "No date" : daysOf(at)) : mixed || !("file" in entry) ? KINDS[entry.kind] : entry.file.app.name;
    const group = groups.get(label);
    if (group) group.push(entry);
    else groups.set(label, [entry]);
  }
  // One kind of thing alone needs no name over it.
  if (groups.size === 1 && by === "kind" && mixed) return [{ entries }];
  return [...groups].map(([label, entries]) => ({ label, entries }));
}

/** Search: the apps and drafts here and the files on every host whose name has `query` in it, best match first. Names only. From Applications it finds every app there is. */
export const findEntries = (index: FileIndex, query: string, place: Place): Entry[] => findByName([...(place.at === "apps" ? everyApp(index) : [...appEntries(index), ...draftEntries(index)]), ...index.files.map(fileEntry)].sort((a, b) => byName(a.name, b.name)), query, (e) => e.name);


export const hostLabel = (index: FileIndex, host: string) => index.hosts.find((h) => h.id === host)?.label ?? host;

/** The key a file had while it was on this device alone, before Alto moved it to a host (the shell's `was`, in no SDK type yet). */
const wasKey = (f: IndexedFile) => (f as { was?: string }).was;
/** The folder, app, draft or file with this id, wherever it is: a file by the one it had before it moved, too. */
export const entryOf = (index: FileIndex, id: string): Entry | undefined => {
  const folder = index.folders.find((d) => folderId(d.host, d.id) === id);
  const file = index.files.find((f) => fileEntry(f).id === id || (wasKey(f) && `file:${wasKey(f)}` === id));
  return folder ? folderEntry(folder) : file ? fileEntry(file) : [...locationEntries(index), ...appEntries(index), ...draftEntries(index), ...otherEntries(index)].find((e) => e.id === id);
};

const NAMES = { library: "Library", recents: "Recents", apps: "Applications", drafts: "Drafts", home: "Home", files: "Files", shared: "Shared", trash: "Trash" };
/** A place's name: the folder's, or its host's at the top. */
export function placeName(index: FileIndex | undefined, place: Place): string {
  if (place.at !== "folder") return NAMES[place.at];
  if (!index) return "";
  return place.folder ? (index.folders.find((d) => d.host === place.host && d.id === place.folder)?.name ?? "") : hostLabel(index, place.host);
}

/** Where a press on a thing in the sidebar goes: into a folder, else to where the thing is, with it selected. */
export const wayTo = (index: FileIndex, entry: Entry): [Place, string?] =>
  "folder" in entry ? [{ at: "folder", host: entry.folder.host, folder: entry.folder.id }] : [entry.kind === "file" ? placeOf(index, entry.file) : { at: entry.kind === "app" ? "apps" : entry.kind === "draft" ? "drafts" : "trash" }, entry.id];

/** Whether a thing in Trash can be opened there, to read (the shell's `opens`, in no SDK type yet): an agent session. No file can. */
export const opensInTrash = (entry: Entry): boolean => entry.kind === "trashed" && (entry.file as { opens?: true }).opens === true;

/** What takes a thing away, in the word Alto's own question has for it. Undefined for what isn't taken away here: a location, a draft, or an app with an older shell. */
export function dropWord(entry: Entry): "Delete" | "Delete forever" | "Leave" | "Remove" | undefined {
  if (entry.kind === "trashed") return "Delete forever";
  if (entry.kind === "folder") return "Delete";
  if (entry.kind === "location" || entry.kind === "draft") return undefined;
  // Someone else's file is left. One whose app isn't here goes from this device's lists alone (the shell's `drop`, in no SDK type yet).
  const drop = (entry.kind === "app" ? entry.app : (entry.file as { drop?: "leave" | "remove" })).drop;
  return drop === "leave" ? "Leave" : drop === "remove" ? "Remove" : entry.kind === "file" ? "Delete" : undefined;
}

/** The folder a file is shown in. */
export const placeOf = (index: FileIndex, f: IndexedFile): FolderPlace => ({ at: "folder", host: f.host, folder: folderOf(index, f) });
/** The same for any thing that is in one: a file or a folder. */
export const holderOf = (index: FileIndex, entry: Entry): FolderPlace | undefined =>
  entry.kind === "file" ? placeOf(index, entry.file) : entry.kind === "folder" ? { at: "folder", host: entry.folder.host, folder: entry.folder.parent } : undefined;

/** A folder, as a path of names: "Alto cloud › Work › Plans". */
export const whereIs = (index: FileIndex, { host, folder }: FolderPlace) => [hostLabel(index, host), ...pathTo(index, host, folder).map((d) => d.name)].join(" › ");

/** A place that went away (its host signed out, its folder deleted), or that an older shell doesn't list: the nearest one still there. A host still being asked may have it yet. */
export function nearest(index: FileIndex, place: Place): Place {
  if ((place.at === "apps" || place.at === "home") && !appsOf(index)) return { at: "library" };
  if (place.at === "drafts" && !draftsOf(index)) return { at: "library" };
  if (place.at !== "folder") return place;
  if (!index.hosts.some((h) => h.id === place.host)) return { at: "library" };
  return place.folder && stateOf(index, place.host) !== "loading" && !index.folders.some((d) => d.host === place.host && d.id === place.folder) ? { ...place, folder: "" } : place;
}


/** The same for several things: the one word they share, where they go together. Leaving is one file at a time, and apps go apart from files. */
export function dropWordOf(index: FileIndex, entries: Entry[]): "Delete" | "Delete forever" | "Remove" | undefined {
  const [word, ...others] = new Set(entries.map(dropWord));
  if (!word || others.length || word === "Leave") return undefined;
  const kinds = new Set(entries.map((e) => e.kind));
  if (kinds.has("app") && kinds.size > 1) return undefined;
  return kinds.has("app") || kinds.has("file") ? (dropsSeveral(index) ? word : undefined) : word;
}

/** Why these can't be deleted at once (dropWordOf), in a few words. */
export function dropsNot(entries: Entry[]): string {
  if (entries.some((e) => e.kind === "location")) return "A location can't be deleted here";
  if (entries.some((e) => e.kind === "draft")) return "A draft app can't be deleted here";
  if (entries.length > 1 && entries.some((e) => dropWord(e) === "Leave")) return "One of these is someone else's: leave it on its own";
  if (entries.some(isAway)) return entries.length > 1 ? "Some of these aren't added" : "This app isn't added";
  const apps = entries.filter((e) => e.kind === "app").length;
  if (apps && apps < entries.length) return "Apps and files are deleted separately";
  return entries.length > 1 ? "These can't be deleted together" : "This can't be deleted";
}
/** Why these can't move at once (sharedTargets), in a few words. */
export function movesNot(index: FileIndex, entries: Entry[]): string {
  if (entries.some((e) => e.kind !== "file" && e.kind !== "folder")) return "Only files and folders can move";
  const fixed = entries.find((e) => e.kind === "file" && !canMove(index, e.file));
  return fixed ? `${fixed.name} can't be moved` : "These are in different locations";
}

/** Where several things may all move to: files and folders of one host, each the person's to move. Undefined where they can't. */
export function sharedTargets(index: FileIndex, entries: Entry[]): { host: string; targets: ReturnType<typeof moveTargets> } | undefined {
  const hosts = new Set<string>();
  for (const e of entries) {
    if (e.kind === "folder") hosts.add(e.folder.host);
    else if (e.kind === "file" && canMove(index, e.file)) hosts.add(e.file.host);
    else return undefined;
  }
  const [host, ...others] = hosts;
  if (!host || others.length) return undefined;
  // Never into one of the folders that move, or under it.
  const under = entries.flatMap((e) => (e.kind === "folder" ? [new Set(moveTargets(index, host, e.folder.id).map((t) => t.value))] : []));
  return { host, targets: moveTargets(index, host).filter((t) => under.every((ok) => ok.has(t.value))) };
}

/** What goes when `entries` move to a folder of their host: a folder takes what is in it along, and nothing goes into a folder that moves, or under it. */
export function going<T extends { kind: "file" | "folder"; key: string }>(index: FileIndex, things: T[], host: string, into: string): T[] {
  const folders = new Set(things.flatMap((t) => (t.kind === "folder" ? [t.key] : [])));
  const within = (folder: string) => pathTo(index, host, folder).some((d) => folders.has(d.id));
  if (within(into)) return [];
  return things.filter((t) => {
    const file = t.kind === "file" ? index.files.find((f) => f.key === t.key) : undefined;
    return !within((file ? folderOf(index, file) : index.folders.find((d) => d.host === host && d.id === t.key)?.parent) ?? "");
  });
}

/** "2 files, 1 folder". */
export const countOf = (entries: Entry[]) =>
  (["app", "draft", "folder", "file", "trashed", "location"] as const)
    .flatMap((kind) => {
      const n = entries.filter((e) => e.kind === kind).length;
      const word = kind === "trashed" ? "file" : kind;
      return n ? [`${n} ${n === 1 ? word : `${word}s`}`] : [];
    })
    .join(", ");

/** Where something on a host may move to (alto-ui/files moveTargets): its top by the host's name, a folder by its path. */
export const moveTargets = (index: FileIndex, host: string, except?: string): { value: string; label: string; folder?: IndexedFolder }[] =>
  targetsOn(index, host, except).map((t) => ({ value: t.id, label: t.path.length ? t.path.join(" › ") : hostLabel(index, host), folder: index.folders.find((d) => d.host === host && d.id === t.id) }));

const BY_LINK = "shared by link";
/** Whether a link opens the file for whoever has it: one shared by link alone, or the person's own with a share link that works now (the shell's `link`, in no SDK type yet). */
export const hasLink = (f: IndexedFile): boolean => sharedHow(f) === BY_LINK || (f as { link?: true }).link === true;

/** What the shell shows the file by, only to see (alto.embedFile; its `previews`, in no SDK type yet). None for one whose app isn't here: opening the file is what brings that. */
export const seenAt = (index: FileIndex, f: IndexedFile): string | undefined => ((index as { previews?: true }).previews && !f.install ? `see:${f.key}` : undefined);

/** When a file last changed, when its host says (the shell's `updated`, in no SDK type yet). */
export const changedAt = (f: IndexedFile) => (f as { updated?: number }).updated;

/** Someone in a shared file: their account's name and picture, and what they may do in it. */
export interface Person {
  name: string;
  image?: string;
  role: "owner" | "editor" | "viewer";
  /** The person looking. */
  you?: true;
}
/** Who is in a shared file, its owner first: the first few, and how many there are. Undefined where its host doesn't say, or the shell is older. */
export function peopleIn(f: IndexedFile): { people: Person[]; count: number } | undefined {
  const { people, peopleCount } = f as { people?: Person[]; peopleCount?: number };
  return people?.length ? { people, count: peopleCount ?? people.length } : undefined;
}

/** Who a thing is by: an app's publisher, as Alto checked it, else whose it is. Undefined where that isn't known, and for a location, which nobody made. */
export function authorOf(index: FileIndex, entry: Entry): string | undefined {
  if (entry.kind === "location") return;
  if (entry.kind === "app") return entry.app.by;
  if (entry.kind === "draft") return "by you";
  const file = entry.kind === "file" ? entry.file : undefined;
  const owner = file && peopleIn(file)?.people.find((p) => p.role === "owner")?.name;
  if (owner) return `by ${owner}`;
  // The folders listed, and what is in Trash, are the person's own.
  const role = file ? roleOf(file) : "owner";
  if (role !== "owner") return role && "shared with you";
  // On this device they go by the Alto cloud's name.
  const host = entry.kind === "folder" ? entry.folder.host : entry.file.host;
  return `by ${accountOn(index, host === "device" ? "cloud" : host)?.name ?? "you"}`;
}

/** The address of an app's DID document, where its publisher lists the keys that may sign it (the shell's swbn/identity.ts reads the same one). A did:key has none: it is its key. */
export function didDocument(did: string): string | undefined {
  if (did.startsWith("did:plc:")) return `https://plc.directory/${did}`;
  if (!did.startsWith("did:web:")) return;
  const [host, ...path] = did.slice("did:web:".length).split(":");
  return `https://${[host, ...(path.length ? path : [".well-known"]), "did.json"].join("/")}`;
}

/** How many things a folder holds. */
export function countIn(index: FileIndex, d: IndexedFolder): number {
  return folderEntries(index, d.host, d.id).length;
}

export const items = (n: number) => `${n} ${n === 1 ? "item" : "items"}`;
