// What is in the place Browse is at, five ways: icons, a list, a table, columns that go a folder deeper to the right, and a
// gallery, one thing large over a strip of them all. A press selects, and shows a file in the Info panel; a double press opens (one
// press on a touch screen), and a right press or a long one opens what can be done.
// The arrow keys move through them; only one is in the tab order.
import {
  ArrowDown02Icon,
  ArrowLeft02Icon,
  ArrowRight02Icon,
  ArrowUp02Icon,
  ArrowUpRight01Icon,
  Cancel01Icon,
  Clock01Icon,
  CloudIcon,
  Add01Icon,
  Copy01Icon,
  CursorRectangleSelection01Icon,
  DashboardSquare01Icon,
  DashboardSquareAddIcon,
  Delete02Icon,
  Download01Icon,
  Edit02Icon,
  PencilRulerIcon,
  PinIcon,
  FileAddIcon,
  Files01Icon,
  FilterIcon,
  Folder01Icon,
  FolderAddIcon,
  FolderExportIcon,
  GalleryThumbnailsIcon,
  GitForkIcon,
  GridViewIcon,
  HardDriveIcon,
  Home01Icon,
  InformationCircleIcon,
  LaptopIcon,
  LayoutTable01Icon,
  LayoutThreeColumnIcon,
  LibraryIcon,
  Link01Icon,
  ListViewIcon,
  Logout03Icon,
  MoreHorizontalIcon,
  Search01Icon,
  ServerStack01Icon,
  SmartPhone01Icon,
  SortByDown02Icon,
  SquareLock02Icon,
  TableIcon,
  DiscoverCircleIcon,
  Undo02Icon,
  UserAdd01Icon,
  UserMultipleIcon,
  ViewOffIcon,
  AtIcon,
  CheckmarkBadge01Icon,
  GithubIcon,
  PackageIcon,
  BotIcon,
  ClipboardIcon,
  DollarCircleIcon,
  Mic01Icon,
  Notification03Icon,
  SparklesIcon,
  Wifi01Icon,
  ChatGptIcon,
  ClaudeIcon,
  GoogleGeminiIcon,
  GoogleIcon,
  Globe02Icon,
  Upload04Icon,
} from "@hugeicons/core-free-icons";
import type { IconSvgElement } from "@hugeicons/react";
import { alto, type FileIndex, type IndexedFile, type IndexedFolder, type TrashedFile } from "@alto-os/sdk";
import { Menu as MenuRoot, MenuContent, MenuContextTrigger } from "@ui-sdk/react/menu";
import { ago } from "alto-ui/ago";
import { Avatar, AvatarGroup, Checkbox, cx, Fold, Icon, IconButton, Item, LikeButton, Line, ScrollFade, Menu, MODAL, Skeleton, SkeletonReveal, Sub, Switch, Tip, useNarrow, type AnyIcon, type Face } from "alto-ui/kit";
import { drivePicture, folderPicture } from "alto-ui/folder";
import { chooses, useMarquee } from "alto-ui/marquee";
import { usePanels } from "alto-ui/kit/panels";
import { createContext, Fragment, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type DragEvent, type HTMLAttributes, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode, type RefObject } from "react";
import { createPortal, flushSync } from "react-dom";
import { shownExtension } from "alto-ui/file-kinds";
import { canMove, daysLeft, fileKind, formatSize, isDraft, ownsFile, pathTo } from "alto-ui/files";
import { keep, kept } from "alto-ui/kept";
import { logoOf } from "./logos";
import { eventIcon, toolIcon } from "./tool-icons";
import { appAwaited, appFiles, appsOf, appUnlisted, authorOf, awaited, changedAt, fromOf, FROMS, startsOn, countIn, countOf, didDocument, downloadsFiles, dropsNot, dropWord, dropWordOf, entryOf, pinsIn, filesOf, filters, folderId, folderInOrder, groupsOf, hasLink, hostLabel, isCounted, items, keepsLooks, seenAt, makesApps, homeable, movesAppsHome, saysFrom, othersComing, movesNot, moveTargets, onHome, takesOffHome, NO_FILTER, opensInTrash, peopleIn, placeName, holderOf, placeOf, roleOf, ROLES, samePlace, sharedTargets, sharingOf, sharingUnknown, type sortsOf, whereIs, accountOn, readTools, saysTools, toolCount, toolName, toolsKnown, toolWords, trashUnread, unlisted, updatesOf, eventsKnown, permissionsOf, connectionsOf, dependenciesOf, says, canSay, saidOf, isVerified, authorIn, updateWord, hasSandbox, type AppConnection, type AppPermission, type AppUpdates, type Choices, type Entry, type FileEntry, type Filter, type FilterBy, type Order, type Place, type SortBy, type ListedApp, type Told, listsApps } from "./files";
import { FilePreview, Sandbox } from "./sandbox";
import { STORE_NAME } from "../../../workers/dashboard/src/name";
import { fileIcon } from "alto-ui/file-icon";

export type View = "icons" | "list" | "table" | "columns" | "gallery";
/** What needs a page wide enough: on a narrower one they are the list. */
export const WIDE: View[] = ["table", "columns"];
export const VIEWS: { value: View; label: string; icon: AnyIcon }[] = [
  { value: "icons", label: "Icons", icon: GridViewIcon },
  { value: "list", label: "List", icon: ListViewIcon },
  { value: "table", label: "Table", icon: TableIcon },
  { value: "columns", label: "Columns", icon: LayoutThreeColumnIcon },
  { value: "gallery", label: "Gallery", icon: GalleryThumbnailsIcon },
];

/** A tap opens on a touch screen, where there is no double press. */
export const touch = matchMedia("(hover: none)").matches;

const LISTS = { library: LibraryIcon, recents: Clock01Icon, apps: DashboardSquare01Icon, drafts: PencilRulerIcon, home: Home01Icon, files: Files01Icon, shared: UserMultipleIcon, trash: Delete02Icon };
/** What a place is: a list of its own, or a host (the device in the person's hands, the cloud, a computer of someone's) and its folders. */
export function placeIcon(place: Place): AnyIcon {
  if (place.at !== "folder") return LISTS[place.at];
  if (place.folder) return Folder01Icon;
  return place.host === "device" ? (touch ? SmartPhone01Icon : LaptopIcon) : place.host === "cloud" ? CloudIcon : ServerStack01Icon;
}

/** How many there are of what loads (Browse `had`). `preview` and `sandbox`: whether what was selected had one. */
export type Had = { here: number; pinned: number; hosts: number; apps: number; preview: boolean; sandbox?: boolean };

/** What the page is showing, and what can be done with it. */
export interface Browse {
  index: FileIndex | undefined;
  trash: TrashedFile[];
  /** False while Trash is still being read. */
  trashRead: boolean;
  /** Trash couldn't be read. */
  trashFailed: boolean;
  /** Why the files couldn't be listed. */
  failed: string | undefined;
  place: Place;
  /** What is typed in Search. While there is any, `entries` are the apps and files it finds, on every host. */
  query: string;
  /** What is shown: what the filter lets through, in order. */
  entries: Entry[];
  /** How many there are without the filter. */
  total: number;
  /** Why `total` isn't all there is: some of it is still on its way, or couldn't be read. */
  short: "waiting" | "unread" | undefined;
  /** Searches for what was typed. */
  find: (query: string) => void;
  selected: string;
  /** The selected thing, when it is one of `entries`. */
  picked: Entry | undefined;
  /** The selected things, when there are two or more: `selected` is "" then. */
  several: Entry[];
  /** The ids of all that is selected, one or several. */
  marked: string[];
  mark: (ids: string[]) => void;
  /** The view in use: a table and columns only on a page wide enough. */
  view: View;
  setView: (view: View) => void;
  /** What the things are in order of. What Search found is best match first. */
  order: Order;
  /** What it can be ordered by here. */
  sorts: ReturnType<typeof sortsOf>;
  setOrder: (order: Order) => void;
  /** A table's columns, as the person likes them. */
  columns: TableColumns;
  setColumns: (columns: TableColumns) => void;
  /** The page a table is on, from 0, how many it has and how many things are on one. */
  page: { at: number; of: number; size: number };
  turnTo: (page: number) => void;
  perPage: PageSize;
  setPerPage: (size: PageSize) => void;
  filter: Filter;
  setFilter: (filter: Filter) => void;
  /** What there is to filter by here. */
  choices: Choices[];
  /** What is here comes from folders everywhere, so each file says where it is instead of what. */
  gathered: boolean;
  /** The folder, crumb or column something is being dragged over. */
  over: string;
  load: () => void;
  /** To a place, with `select` selected there. */
  go: (place: Place, select?: string) => void;
  /** To the folder this one is in, with it selected. */
  up: () => void;
  select: (id: string) => void;
  /** The keyboard's focus goes to what is selected once the page has drawn, or to the first thing. */
  focusSoon: () => void;
  open: (entry: Entry) => void;
  canRename: (entry: Entry) => boolean;
  rename: (entry: Entry) => void;
  move: (entry: Entry) => void;
  /** Into a folder on its host, by the folder's id. */
  moveTo: (entry: Entry, folder: string) => void;
  remove: (entry: Entry) => void;
  /** The same for several at once. */
  moveAll: (entries: Entry[]) => void;
  removeAll: (entries: Entry[]) => void;
  putBackAll: (entries: Entry[]) => void;
  /** Puts them all on Home, or takes them off it. */
  homeAll: (entries: Entry[], on: boolean) => void;
  forkAll: (files: IndexedFile[]) => void;
  downloadAll: (files: IndexedFile[]) => void;
  copyLinks: (files: IndexedFile[]) => void;
  /** Adds apps that aren't here, and opens none. */
  addApps: (apps: ListedApp[]) => void;
  /** Makes an app the person's own, as another one: Alto asks first, and opens it. */
  forkApp: (app: ListedApp) => void;
  share: (file: IndexedFile) => void;
  copyLink: (file: IndexedFile) => void;
  fork: (file: IndexedFile, into?: string) => void;
  download: (file: IndexedFile) => void;
  closeWeb: (file: IndexedFile) => void;
  putBack: (file: TrashedFile) => void;
  /** Puts a file or a folder on Alto's Home, as an icon among the apps' that opens it. */
  addToHome: (entry: Entry) => void;
  /** Takes it off: it stays where it is. */
  offHome: (entry: Entry) => void;
  /** Puts it in the sidebar's Pinned, here and in Alto's own, or takes it out. */
  pin: (entry: Entry, on: boolean) => void;
  /** How many there were here, and of each part of the sidebar, when the page was last whole: for the shape of what is on its way. */
  had: Had;
  /** The files that were open in the right panel before a reload, by their ids, until they are listed. */
  coming: string[];
  /** The files open to use in the right panel, each a tab beside Info. */
  tabs: FileEntry[];
  /** The right panel's tabs by their ids, the one shown first, then by when each last was. Info is "". */
  shown: string[];
  showTab: (id: string) => void;
  openHere: (entry: FileEntry) => void;
  closeTab: (id: string) => void;
  emptyTrash: () => void;
  /** Opens Alto's Settings, over Browse. */
  openSettings: () => void;
  /** Alto's own pages, by the keys the shell opens them by: the menu under its name. */
  openPage: (key: string, name: string) => void;
  /** Opens Alto's store, from Applications, for a person who has it. */
  openStore: (() => void) | undefined;
  /** Asks for a feed of the person's own for an app's updates. `done` throws why it can't be. */
  askFeed: (app: ListedApp, value: string, done: (url: string) => Promise<void>) => void;
  /** Asks for the dollars a day it may spend on AI. */
  askLimit: (app: ListedApp, value: string, done: (dollars: number) => Promise<void>) => void;
  /** New, on every page: in this folder, or at the top of the host that keeps folders. Undefined with no such host here. */
  newFolder: (() => void) | undefined;
  newFile: (() => void) | undefined;
  /** Asks for files from the person's computer, to put here. */
  pickFiles: (() => void) | undefined;
  /** Alto's New app dialog. */
  newApp: () => void;
  /** Library's alone, as it has every location's things. */
  newLocation: (() => void) | undefined;
  dragOf: (entry: Entry) => HTMLAttributes<HTMLElement>;
  dropOn: (id: string, host: string, folder: string) => HTMLAttributes<HTMLElement>;
}

export const BrowseContext = createContext<Browse | null>(null);
export function useBrowse() {
  const browse = useContext(BrowseContext);
  if (!browse) throw new Error("useBrowse is for what is inside Browse");
  return browse;
}

// --- What a thing looks like and says

/** An icon or a letter on a plate the size and shape of an app's icon. */
function Plate({ size, icon, letter }: { size: number; icon?: AnyIcon; letter?: string }) {
  return (
    <span className="glyph is-plate" style={{ width: size, height: size, fontSize: Math.max(11, Math.round(size * 0.44)), borderRadius: Math.round(size * 0.26) }} aria-hidden>
      {icon ? <Icon name={icon} size={Math.max(14, size / 2)} /> : letter}
    </span>
  );
}

export const Picture = ({ src, size }: { src: string; size: number }) => <img className="glyph" src={src} alt="" width={size} height={size} draggable={false} />;

/** An app's icon: its first letter when it has none. */
export const AppPicture = ({ app, size }: { app: { name: string; icon?: string }; size: number }) => (app.icon ? <Picture src={app.icon} size={size} /> : <Plate size={size} letter={[...app.name][0]?.toUpperCase()} />);

/** A location's drive, a folder, an app's icon, or for a file the icon of its kind (alto-ui/file-icon): from 32px on, on a tile. */
export function Glyph({ entry, size }: { entry: Entry; size: number }) {
  // Too small a one has no room for its icon, and keeps its color.
  if (entry.kind === "folder") return <Picture src={folderPicture(size < 32 ? { color: entry.folder.color } : entry.folder)} size={size} />;
  if (entry.kind === "location") return <Picture src={drivePicture(size < 32 ? undefined : (placeIcon({ at: "folder", host: entry.folder.host, folder: "" }) as IconSvgElement))} size={size} />;
  if (entry.kind === "app") return <AppPicture app={entry.app} size={size} />;
  if (entry.kind === "draft") return <AppPicture app={entry.draft} size={size} />;
  const small = size < 32;
  return (
    <span className={cx("glyph", !small && "is-file")} style={{ width: size, height: size }} aria-hidden>
      <Icon name={fileIcon(entry.file.app, entry.name)} size={small ? size : Math.round(size * 0.5)} />
    </span>
  );
}

/** A file's name, with its app's extension after it: for show, never part of the name. */
function Name({ entry }: { entry: Entry }) {
  const ext = entry.kind === "file" ? shownExtension(entry.file.app, entry.name) : undefined;
  return (
    <>
      {entry.name}
      {ext && <span className="ext">.{ext}</span>}
    </>
  );
}

/** A press on how many more there are, or in the list that opens, is none on the row. One on a face is. */
const ofRest = (e: MouseEvent) => void ((e.target as Element).closest("button, .pop") && e.stopPropagation());
/** Who a shared file is shared with, or only that it is, where its host doesn't say who. */
function SharedWith({ entry, lead }: { entry: Entry; lead?: boolean }) {
  if (entry.kind !== "file" || !entry.file.shared) return null;
  const shared = peopleIn(entry.file);
  if (shared)
    return (
      <span className="shared-with" onClick={ofRest} onPointerDown={ofRest} onContextMenu={ofRest}>
        <AvatarGroup label={`Shared, ${shared.count} ${shared.count === 1 ? "person" : "people"}`} people={shared.people.map((p) => ({ name: p.name, image: p.image, note: p.you ? "You" : ROLES[p.role] }))} count={shared.count} max={4} size={20} tabIndex={lead ? 0 : -1} />
      </span>
    );
  return hasLink(entry.file) ? null : "Shared";
}

const NONE = "None";
const counted = (n: number, what: string) => (n ? `${n} ${n === 1 ? what : `${what}s`}` : NONE);
const DOES = { reads: "Read-only", destroys: "Destructive" };
/** The tools an app gives agents: the page reads them while its table shows (main.tsx). */
function ToolGroup({ app, lead }: { app: ListedApp; lead?: boolean }) {
  // One with no build has nothing to read.
  const n = app.soon ? null : toolCount(app);
  const all = (typeof n === "number" && toolsKnown(app)) || [];
  const faces = all.map((t): Face => ({ name: toolName(t), icon: toolIcon(t), note: t.does && DOES[t.does] }));
  return (
    <SkeletonReveal loading={n === undefined} skeleton={<GroupWait />}>
      {typeof n === "number" ? <IconGroup label={counted(n, "tool")} first={onceEach(faces)} all={faces} lead={lead} /> : null}
    </SkeletonReveal>
  );
}

/** The events it tells agents of, read with its tools. */
function EventGroup({ app, lead }: { app: ListedApp; lead?: boolean }) {
  const n = app.soon ? null : toolCount(app);
  const faces = eventsKnown(app).map((e): Face => ({ name: toolName(e), icon: eventIcon(e) }));
  return (
    <SkeletonReveal loading={n === undefined} skeleton={<GroupWait />}>
      {typeof n === "number" ? <IconGroup label={counted(faces.length, "event")} first={onceEach(faces)} all={faces} lead={lead} /> : null}
    </SkeletonReveal>
  );
}

/** Whether an app has a start page. One that isn't here says so with its tools. */
function StartPage({ app }: { app: ListedApp }) {
  const has = startsOn(app);
  return (
    <SkeletonReveal loading={has === undefined && !!app.away && !app.soon && toolCount(app) === undefined} skeleton={<Words width={24} />}>
      {has === undefined ? null : has ? "Yes" : "No"}
    </SkeletonReveal>
  );
}
/** A few faces or icons, on their way. */
const GroupWait = () => <Skeleton width={54} height={20} radius={10} />;
/** What is said of an app once it is asked (main.tsx), in a cell: nothing where it can't be said, or couldn't be read. */
function Says<W extends Told>({ what, app, width = 40, group, children }: { what: W; app: ListedApp; width?: number; group?: boolean; children: (now: NonNullable<ReturnType<typeof saidOf<W>>>) => ReactNode }) {
  const now = canSay(what, app) ? saidOf(what, app) : null;
  return (
    <SkeletonReveal loading={now === undefined} skeleton={group ? <GroupWait /> : <Words width={width} />}>
      {now ? children(now) : null}
    </SkeletonReveal>
  );
}
/** What an app is built with, or uses, as people are: a few of their icons, and a press opens them all. */
function IconGroup({ label, first, all, lead }: { label: string; first: Face[]; all: Face[]; lead?: boolean }) {
  if (!all.length)
    return (
      <span className="no-things" role="img" aria-label={NONE}>
        –
      </span>
    );
  return (
    <span className="things" onClick={ofRest} onPointerDown={ofRest} onContextMenu={ofRest}>
      <AvatarGroup label={label} people={first} count={all.length} max={4} size={20} list={all} tabIndex={lead ? 0 : -1} />
    </span>
  );
}
/** Each picture once, then each icon once, and only then the ones that look like one before. */
const onceEach = (faces: Face[]) => {
  const again = (f: Face) => faces.find((o) => (f.image ? o.image === f.image : !o.image && o.icon === f.icon)) !== f;
  const rank = (f: Face) => (again(f) ? 2 : f.image ? 0 : 1);
  return [...faces].sort((a, b) => rank(a) - rank(b));
};
/** The packages an app is built with. */
function Packages({ all, lead }: { all: { name: string; version: string }[]; lead?: boolean }) {
  const faces = all.map(({ name, version }): Face => ({ name, note: version, ...(logoOf(name) ? { image: logoOf(name) } : { icon: PackageIcon }) }));
  return <IconGroup label={counted(all.length, "package")} first={onceEach(faces)} all={faces} lead={lead} />;
}
const Connected = ({ all, lead }: { all: AppConnection[]; lead?: boolean }) => {
  const faces = all.map((c): Face => ({ name: c.name, ...(c.kind === "site" ? {} : { note: c.detail }), ...(c.icon ? { image: c.icon } : c.kind === "app" ? {} : { icon: connectsBy(c) }) }));
  return <IconGroup label={counted(all.length, "connection")} first={faces} all={faces} lead={lead} />;
};
const MAY: Readonly<Record<string, IconSvgElement>> = { ai: SparklesIcon, microphone: Mic01Icon, github: GithubIcon, atproto: AtIcon, clipboard: ClipboardIcon, "local-network": Wifi01Icon, agents: BotIcon, names: Files01Icon, notifications: Notification03Icon };
/** An icon for what an app may use. */
const mayIcon = ({ cap }: { cap: string }) => MAY[cap] ?? SquareLock02Icon;
const Permitted = ({ all, lead }: { all: AppPermission[]; lead?: boolean }) => {
  const faces = all.map((p): Face => ({ name: p.name, icon: mayIcon(p), note: STATES[p.state] }));
  return <IconGroup label={counted(all.length, "permission")} first={faces} all={faces} lead={lead} />;
};
/** Who an app is by, with Alto's check where it made sure of them. */
function Author({ entry }: { entry: Entry }) {
  const by = authorIn(entry);
  return by && entry.kind === "app" && isVerified(entry.app) ? <Verified by={by} /> : by;
}

/** Where an app is from, each on a tone of its own. */
function Source({ entry }: { entry: Entry }) {
  const from = fromOf(entry);
  return (
    from && (
      <span className="source" data-from={from}>
        {FROMS[from]}
      </span>
    )
  );
}

/**
 * Who a shared file is shared with, and a link when one opens it; only that it is shared, where its host says neither.
 * `brief`: an icon alone, where there is no room for people.
 */
function SharedMark({ entry, brief, lead }: { entry: Entry; brief?: boolean; lead?: boolean }) {
  if (entry.kind !== "file" || !entry.file.shared) return null;
  const shared = brief ? undefined : peopleIn(entry.file);
  const link = hasLink(entry.file);
  return (
    <>
      {shared && <SharedWith entry={entry} lead={lead} />}
      {(link || !shared) && (
        <span className={cx("shared-mark", link && "is-link")} role="img" aria-label={link ? "Shared by link" : "Shared"}>
          <Icon name={link ? Link01Icon : UserMultipleIcon} size={14} />
        </span>
      )}
    </>
  );
}

const kindOf = (entry: Entry) => (entry.kind === "location" ? "Location" : entry.kind === "folder" ? "Folder" : entry.kind === "app" ? "Application" : entry.kind === "draft" ? "Draft app" : entry.kind === "file" ? fileKind(entry.file) : entry.file.app.name);
/** The same for Details, where the app a file is of has a row of its own. */
const typeOf = (entry: Entry) => (entry.kind === "file" && isDraft(entry.file) ? "Draft" : "file" in entry && !opensInTrash(entry) ? "File" : kindOf(entry));
const addedOf = ({ added }: ListedApp) => (added === undefined ? "not added" : ago(added));
const openedOf = (entry: Entry) => (entry.kind === "app" ? (entry.app.away ? addedOf(entry.app) : `added ${addedOf(entry.app)}`) : entry.kind === "draft" ? `edited ${ago(entry.draft.edited)}` : entry.kind === "file" && entry.file.at !== undefined ? ago(entry.file.at) : "");
/** A file's size, or how much there is in a folder or of an app: nothing while there may be more. */
function sizeOf(index: FileIndex, entry: Entry): string {
  if ("folder" in entry) return !isCounted(index, entry.folder.host) ? "" : items(countIn(index, entry.folder));
  if (entry.kind === "file") return entry.file.size === undefined ? "" : formatSize(entry.file.size);
  const files = entry.kind === "app" && !appAwaited(index, entry.app.did) && !appUnlisted(index, entry.app.did) ? filesOf(index, entry.app) : 0;
  return files ? `${files} ${files === 1 ? "file" : "files"}` : "";
}
/** What a list in the Info panel says at a thing's end: how large it is and when it last changed, else was opened, as far as that is known, or else where it is. */
function endOf(index: FileIndex, entry: Entry): string {
  if (entry.kind === "app" || entry.kind === "draft") return sentence(openedOf(entry));
  if (entry.kind === "trashed") return `Deleted ${ago(entry.file.deleted)}`;
  const at = entry.kind === "file" ? (changedAt(entry.file) ?? entry.file.at) : undefined;
  const known = [sizeOf(index, entry), at === undefined ? "" : ago(at)].filter(Boolean).join(" · ");
  if (known) return sentence(known);
  if (entry.kind === "file" && isDraft(entry.file)) return "Draft";
  const holder = holderOf(index, entry);
  return holder ? whereIs(index, holder) : "";
}
const leftOf = (file: TrashedFile) => {
  const days = daysLeft(file.purgeAt);
  return `${days} ${days === 1 ? "day" : "days"}`;
};

const sentence = (s: string) => s.slice(0, 1).toUpperCase() + s.slice(1);
/** Whether this is Applications, where every thing is one, so each says what it does instead. */
const inApps = (b: Browse) => b.place.at === "apps" && !b.query;
const inDrafts = (b: Browse) => b.place.at === "drafts" && !b.query;
const whereOf = (b: Browse, entry: Entry) => {
  const at = b.gathered && holderOf(b.index!, entry);
  return at ? whereIs(b.index!, at) : undefined;
};
/** What a thing is, or where it is in a place that gathers them. */
const whatOf = (b: Browse, entry: Entry) =>
  entry.kind === "app" ? (inApps(b) && entry.app.description) || (b.gathered ? "Applications" : kindOf(entry)) : entry.kind === "draft" ? (entry.draft.added ? "In your apps" : inDrafts(b) || inApps(b) ? "Not in your apps yet" : kindOf(entry)) : whereOf(b, entry) ?? kindOf(entry);

// --- A table's columns

type ColumnId = "from" | "what" | "about" | "author" | "category" | "people" | "link" | "start" | "tools" | "events" | "permissions" | "limit" | "connections" | "dependencies" | "size" | "date" | "version" | "updates" | "channel" | "served" | "source" | "did" | "left";
/** How the person likes a table's columns: in which order, and without which. The name is always first. */
export type TableColumns = { order: ColumnId[]; off: ColumnId[] };
export const COLUMNS: TableColumns = { order: ["from", "what", "about", "author", "category", "people", "link", "start", "tools", "events", "permissions", "limit", "connections", "dependencies", "size", "date", "version", "updates", "channel", "served", "source", "did", "left"], off: [] };

/** How many things a table may have on a page. "all" is one page of everything. */
export const PAGE_SIZES = ["10", "25", "50", "100", "all"] as const;
export type PageSize = (typeof PAGE_SIZES)[number];

interface Column {
  id: ColumnId | "name";
  label: string;
  /** The order it gives, by the way each end of it runs. */
  sort?: { value: SortBy; ways: [string, string] };
  /** What a filter on it is by: the first of these that tells things apart here. */
  filter?: FilterBy[];
  /** The least it takes, and its track in the grid. */
  least: number;
  track: string;
  /** `lead`: its row is the one in the tab order. */
  cell: (entry: Entry, lead?: boolean) => ReactNode;
}

/** All the columns in the person's order, those another place has too. One that is new since they chose goes after the one it is after here. */
function orderOf({ columns }: Browse): ColumnId[] {
  const order = columns.order.filter((id) => COLUMNS.order.includes(id));
  COLUMNS.order.forEach((id, i) => order.includes(id) || order.splice(i ? order.indexOf(COLUMNS.order[i - 1]!) + 1 : 0, 0, id));
  return order;
}

/** Every column there is to have here, in the person's order, after the name. */
function columnsOf(b: Browse): Column[] {
  const trash = b.place.at === "trash" && !b.query;
  const { sorts } = b;
  const sort = (by: SortBy) => sorts.find((s) => s.value === by);
  // Where a thing is, and what an app does, take more room than a kind.
  const more = b.gathered || inApps(b) || inDrafts(b);
  const listed = listsApps(b.place, b.query);
  // Where apps are listed, once the shell says which have a start page. One that isn't here says so with its tools.
  const others = b.entries.some((e) => e.kind === "app" && e.app.away) || (inApps(b) && !!b.index && othersComing(b.index));
  const apps = listed && (!b.index || others || !!appsOf(b.index)?.some((a) => a.startPage !== undefined));
  /** What Info says of an app, a column each, wherever apps are listed. */
  const ofApp = (id: ColumnId, label: string, least: number, cell: (app: ListedApp, entry: Entry, lead?: boolean) => ReactNode, more?: Partial<Column>): Column => ({ id, label, least, track: `${least}px`, cell: (entry, lead) => entry.kind === "app" && cell(entry.app, entry, lead), ...more });
  const told = (what: Told, ...columns: Column[]) => (!b.index || says(what, b.index) ? columns : []);
  const facts: Column[] =
    !listed
      ? []
      : [
          // In Applications it is what a row says first.
          ...(inApps(b) ? [] : [ofApp("about", "About", 240, (app) => app.description)]),
          ofApp("author", "Author", 144, () => "", { sort: sort("author"), filter: ["author"], cell: (entry) => <Author entry={entry} /> }),
          ofApp("category", "Category", 112, (app) => app.category, { sort: sort("category"), filter: ["category"] }),
          ...(!b.index || saysTools(b.index) ? [ofApp("events", "Events", 112, (app, _, lead) => <EventGroup app={app} lead={lead} />)] : []),
          ...told(
            "permissions",
            ofApp("permissions", "Permissions", 112, (app, _, lead) => <Says what="permissions" app={app} group>{(all) => <Permitted all={all} lead={lead} />}</Says>, { filter: ["permissions"] }),
            ofApp("limit", "AI limit", 80, (app) => <Says what="permissions" app={app}>{(all) => all.find((p) => p.spend)?.spend?.label}</Says>),
          ),
          ...told("connections", ofApp("connections", "Connections", 112, (app, _, lead) => <Says what="connections" app={app} group>{(all) => <Connected all={all} lead={lead} />}</Says>, { filter: ["connections"] })),
          ...told("dependencies", ofApp("dependencies", "Dependencies", 112, (app, _, lead) => <Says what="dependencies" app={app} group>{(all) => (all === "unlisted" ? null : <Packages all={all} lead={lead} />)}</Says>)),
          ofApp("version", "Version", 80, (app) => app.version ?? (app.soon ? "No build" : "")),
          ...told(
            "updates",
            ofApp("updates", "Updates", 112, (app) => <Says what="updates" app={app} width={64}>{updateWord}</Says>, { filter: ["updates"] }),
            ofApp("channel", "Channel", 88, (app) => <Says what="updates" app={app}>{(u) => u.channel && channelName(u.channel)}</Says>),
          ),
          ofApp("served", "Served by", 208, (app) => app.servedBy ?? (app.source !== undefined && !app.away ? "This device" : "")),
          ofApp("source", "Source DID", 264, (app) => app.source),
          ofApp("did", "App ID", 264, (app) => app.did),
        ];
  const all: (Column | undefined)[] = [
    ...facts,
    listed && (!b.index || saysFrom(b.index, b.entries)) ? { id: "from", label: "Source", sort: sort("from"), filter: ["from"], least: 80, track: "80px", cell: (entry) => <Source entry={entry} /> } : undefined,
    {
      id: "what",
      label: inApps(b) ? "About" : inDrafts(b) ? "Status" : b.gathered ? "Where" : "Kind",
      sort: sort("kind"),
      filter: inApps(b) || inDrafts(b) ? undefined : b.gathered ? ["host"] : ["kind", "app"],
      least: inApps(b) ? 240 : more ? 140 : 132,
      track: more ? "minmax(0, 0.8fr)" : "132px",
      cell: (entry) => (trash ? kindOf(entry) : whatOf(b, entry)),
    },
    ...(trash || inApps(b) || inDrafts(b)
      ? []
      : [
          { id: "people" as const, label: "People", filter: ["people" as const, "sharing" as const], least: 104, track: "104px", cell: (entry: Entry, lead?: boolean) => <SharedWith entry={entry} lead={lead} /> },
          {
            id: "link" as const,
            label: "Link",
            least: 72,
            track: "72px",
            cell: (entry: Entry) =>
              entry.kind === "file" &&
              hasLink(entry.file) && (
                <Tip label="Anyone with the link can open it" side="top">
                  <span className="by-link">
                    <Icon name={Link01Icon} size={14} />
                    Anyone
                  </span>
                </Tip>
              ),
          },
        ]),
    apps ? { id: "start", label: "Start page", filter: ["start"], least: 72, track: "72px", cell: (entry) => entry.kind === "app" && <StartPage app={entry.app} /> } : undefined,
    listed && (!b.index || (saysTools(b.index) && (others || !!appsOf(b.index)?.length))) ? { id: "tools", label: "Tools", filter: ["tools"], least: 112, track: "112px", cell: (entry, lead) => entry.kind === "app" && <ToolGroup app={entry.app} lead={lead} /> } : undefined,
    sort("size") && { id: "size", label: sort("size")!.label, sort: sort("size"), filter: ["size"], least: 72, track: "72px", cell: (entry) => sizeOf(b.index!, entry) },
    {
      id: "date",
      label: sort("date")!.label,
      sort: sort("date"),
      filter: ["date"],
      least: 128,
      track: "128px",
      cell: (entry) => sentence(entry.kind === "trashed" ? ago(entry.file.deleted) : entry.kind === "app" && inApps(b) ? addedOf(entry.app) : entry.kind === "draft" && inDrafts(b) ? ago(entry.draft.edited) : openedOf(entry)),
    },
    trash ? { id: "left", label: "Gone for good in", least: 128, track: "128px", cell: (entry) => (entry.kind === "trashed" ? leftOf(entry.file) : "") } : undefined,
  ];
  return orderOf(b).flatMap((id) => all.find((c) => c?.id === id) ?? []);
}

/** What a row takes before its columns: the margins, the checkbox, the picture with some of the name, and the menu. */
const ROW_LEAST = 16 + 10 + 16 + 12 + 180 + 12 + 32;

/** The columns a table has, which scroll sideways past its room. `line`: there is no room for columns, so what they say is a line under the name. */
function useColumns(b: Browse, table: RefObject<HTMLElement | null>) {
  const [width, setWidth] = useState(Infinity);
  useLayoutEffect(() => {
    const measure = () => setWidth(table.current!.clientWidth || Infinity);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(table.current!);
    return () => watch.disconnect();
  }, [table]);
  const all = columnsOf(b);
  const on = all.filter((c) => c.id === "name" || !b.columns.off.includes(c.id));
  const line = (width < 480 && on.length > 0) || undefined;
  const shown = line ? [] : on;
  const least = shown.reduce((sum, c) => sum + c.least + 12, ROW_LEAST);
  return { all, shown, line, style: { "--cols": ["minmax(0, 1fr)", ...shown.map((c) => c.track), "32px"].join(" "), "--least": line ? undefined : `${least}px` } as CSSProperties };
}

/** The same in one line, where there are no columns: in the list, a table with little room, and the gallery. */
const lineOf = (b: Browse, entry: Entry): string =>
  (inApps(b) ? [fromOf(entry) && FROMS[fromOf(entry)!], whatOf(b, entry), entry.kind === "draft" && openedOf(entry)] : entry.kind === "trashed" ? [kindOf(entry), `deleted ${ago(entry.file.deleted)}`, `${leftOf(entry.file)} left`] : [whatOf(b, entry), sizeOf(b.index!, entry), openedOf(entry)]).filter(Boolean).join(" · ");

// --- The menus. The bar has each of them, and a right press on the page all of them; a right press on a thing, and the
// "…" at the end of its row, have what can be done with it.

/** The views there is room for. */
function useViews() {
  const narrow = useNarrow();
  return VIEWS.filter((v) => !narrow || !WIDE.includes(v.value));
}

export function ViewItems() {
  const b = useBrowse();
  return useViews().map((v) => (
    <Item key={v.value} icon={v.icon} checked={b.view === v.value} onSelect={() => b.setView(v.value)}>
      {v.label}
    </Item>
  ));
}

/** What to go by, then which way. */
export function SortItems() {
  const b = useBrowse();
  const { by, back } = b.order;
  const { sorts } = b;
  return (
    <>
      {sorts.map((s) => (
        <Item key={s.value} checked={by === s.value} onSelect={() => b.setOrder({ by: s.value, back: by === s.value && back })}>
          {s.label}
        </Item>
      ))}
      <Line />
      {sorts.find((s) => s.value === by)?.ways.map((way, i) => (
        <Item key={way} checked={back === (i === 1)} onSelect={() => b.setOrder({ by, back: i === 1 })}>
          {way}
        </Item>
      ))}
    </>
  );
}

/** Whether there is anything to filter by, or a filter to take off. */
export const canFilter = ({ choices, filter }: Browse) => choices.some((c) => c.tells) || filters(filter);

/** Whether filtering by it does anything here, or is done. */
const offers = (b: Browse, { by, tells }: Choices) => tells || !!b.filter[by]?.length;

/** What there is to choose of one thing to filter by: any number of them, and the menu stays for the next. */
function ChoiceItems({ of: { by, choices } }: { of: Choices }) {
  const b = useBrowse();
  const chosen = b.filter[by] ?? [];
  return choices.map((c) => (
    <Item
      key={c.value}
      icon={by === "host" ? placeIcon({ at: "folder", host: c.value, folder: "" }) : undefined}
      media={c.person ? <Avatar name={c.person.name} image={c.person.image} size={20} /> : by !== "app" ? undefined : c.icon ? <img src={c.icon} alt="" width={16} height={16} /> : <Plate size={16} letter={[...c.label][0]?.toUpperCase()} />}
      checked={chosen.includes(c.value)}
      keepOpen
      onSelect={() => b.setFilter({ ...b.filter, [by]: chosen.includes(c.value) ? chosen.filter((v) => v !== c.value) : [...chosen, c.value] })}
    >
      {c.label}
    </Item>
  ));
}

/** All there is to filter by, each with its choices beside it. One that says the same of everything here is off. */
export function FilterItems() {
  const b = useBrowse();
  return (
    <>
      {b.choices.map((of) => {
        const { by, label, choices } = of;
        const chosen = b.filter[by] ?? [];
        const [first, ...more] = choices.filter((c) => chosen.includes(c.value));
        return (
          <Fragment key={by}>
            {(by === "role" || by === "date") && <Line />}
            {offers(b, of) ? (
              <Sub label={first ? `${label}: ${first.label}${more.length ? ` +${more.length}` : ""}` : label}>
                <ChoiceItems of={of} />
              </Sub>
            ) : (
              <Item disabled end={<Icon name="chevron-right" size={16} />}>
                {label}
              </Item>
            )}
          </Fragment>
        );
      })}
      <Line />
      <Item disabled={!filters(b.filter)} onSelect={() => b.setFilter(NO_FILTER)}>
        Clear filter
      </Item>
    </>
  );
}

/** What New makes. `named`: in a menu with other things in it, so each says New itself. */
export function NewItems({ named }: { named?: boolean }) {
  const b = useBrowse();
  const label = (what: string) => (named ? `New ${what}` : what[0]!.toUpperCase() + what.slice(1));
  return (
    <>
      <Item icon={FolderAddIcon} disabled={!b.newFolder} onSelect={b.newFolder}>{label("folder")}</Item>
      <Item icon={FileAddIcon} disabled={!b.newFile} onSelect={b.newFile}>{label("file")}</Item>
      {b.pickFiles && <Item icon={Upload04Icon} onSelect={b.pickFiles}>Upload files</Item>}
      {(!b.index || makesApps(b.index)) && <Item icon={DashboardSquareAddIcon} disabled={!b.index} onSelect={b.newApp}>{label("app")}</Item>}
      {b.newLocation && <Item icon={HardDriveIcon} onSelect={b.newLocation}>{label("location")}</Item>}
    </>
  );
}

/** Shows the Info panel about what is selected. */
function InfoItem({ select }: { select: string }) {
  const b = useBrowse();
  const panels = usePanels();
  return (
    <Item
      icon={InformationCircleIcon}
      onSelect={() => {
        b.select(select);
        b.showTab("");
        if (!panels.isOpen("right")) panels.toggle("right");
      }}
    >
      Get info
    </Item>
  );
}

function HomeItem({ entry, thing }: { entry: Entry; thing: object }) {
  const b = useBrowse();
  if (entry.kind === "app" && !homeable(b.index!, entry.app)) return null;
  const off = onHome(thing) && takesOffHome(b.index!);
  return (
    <Item icon={Home01Icon} onSelect={() => (off ? b.offHome(entry) : b.addToHome(entry))}>
      {off ? "Remove from Home" : "Add to Home"}
    </Item>
  );
}

/** Whether it can be pinned: a file, a folder or an app, with a shell that keeps them. */
const canPin = (index: FileIndex, entry: Entry) => !!pinsIn(index) && (entry.kind === "file" || entry.kind === "folder" || (entry.kind === "app" && !entry.app.away));

function PinItem({ entry }: { entry: Entry }) {
  const b = useBrowse();
  if (!canPin(b.index!, entry)) return null;
  const on = pinsIn(b.index!)!.includes(entry.id);
  return (
    <Item icon={PinIcon} onSelect={() => b.pin(entry, !on)}>
      {on ? "Unpin" : "Pin"}
    </Item>
  );
}

/** Takes it away, in the word for it. Alto asks first, or Browse for what is in Trash; an empty folder just goes. */
function DropItem({ entry }: { entry: Entry }) {
  const b = useBrowse();
  const word = dropWord(entry);
  return (
    word && (
      <>
        <Line />
        <Item icon={dropIcon(word)} danger shortcut="mod+delete" onSelect={() => b.remove(entry)}>{entry.kind === "folder" ? word : `${word}…`}</Item>
      </>
    )
  );
}
const dropIcon = (word: string) => (word === "Leave" ? Logout03Icon : Delete02Icon);

function EntryItems({ entry }: { entry: Entry }) {
  const b = useBrowse();
  const index = b.index!;
  if (entry.kind === "trashed")
    return (
      <>
        {opensInTrash(entry) && <Item icon={ArrowUpRight01Icon} shortcut="enter" onSelect={() => b.open(entry)}>Open</Item>}
        <Item icon={Undo02Icon} onSelect={() => b.putBack(entry.file)}>Put back</Item>
        <InfoItem select={entry.id} />
        <DropItem entry={entry} />
      </>
    );
  if (entry.kind === "location")
    return (
      <>
        <Item icon={ArrowUpRight01Icon} shortcut="enter" onSelect={() => b.open(entry)}>Open</Item>
        <InfoItem select={entry.id} />
      </>
    );
  if (entry.kind === "folder")
    return (
      <>
        <Item icon={ArrowUpRight01Icon} shortcut="enter" onSelect={() => b.open(entry)}>Open</Item>
        <InfoItem select={entry.id} />
        <HomeItem entry={entry} thing={entry.folder} />
        <PinItem entry={entry} />
        <Line />
        <Item icon={Edit02Icon} shortcut="f2" onSelect={() => b.rename(entry)}>{keepsLooks(index, entry.folder.host) ? "Edit…" : "Rename…"}</Item>
        <Item icon={FolderExportIcon} onSelect={() => b.move(entry)}>Move to…</Item>
        <DropItem entry={entry} />
      </>
    );
  if (entry.kind === "draft")
    return (
      <>
        <Item icon={ArrowUpRight01Icon} shortcut="enter" onSelect={() => b.open(entry)}>Open</Item>
        {!inDrafts(b) && <Item icon={placeIcon({ at: "drafts" })} onSelect={() => b.go({ at: "drafts" }, entry.id)}>Show in Drafts</Item>}
        <InfoItem select={entry.id} />
      </>
    );
  if (entry.kind === "app")
    return (
      <>
        <Item icon={ArrowUpRight01Icon} shortcut="enter" disabled={entry.app.soon} end={entry.app.soon && "No build yet"} onSelect={() => b.open(entry)}>Open</Item>
        {entry.app.away && !entry.app.soon && <Item icon={Add01Icon} onSelect={() => b.addApps([entry.app])}>Add to your apps</Item>}
        {!inApps(b) && <Item icon={DashboardSquare01Icon} onSelect={() => b.go({ at: "apps" }, entry.id)}>Show in Applications</Item>}
        <InfoItem select={entry.id} />
        <HomeItem entry={entry} thing={entry.app} />
        <PinItem entry={entry} />
        {entry.app.forkable && <Item icon={GitForkIcon} onSelect={() => b.forkApp(entry.app)}>Fork…</Item>}
        <DropItem entry={entry} />
      </>
    );
  const f = entry.file;
  const owner = ownsFile(index, f);
  const inCloud = f.host === "cloud" && !f.install && !f.workspace;
  const at = placeOf(index, f);
  const elsewhere = !samePlace(b.place, at) || !!b.query;
  return (
    <>
      <Item icon={ArrowUpRight01Icon} shortcut="enter" onSelect={() => b.open(entry)}>Open in {f.app.name}</Item>
      {elsewhere && <Item icon={placeIcon(at)} onSelect={() => b.go(at, entry.id)}>Show in {at.folder ? `“${placeName(index, at)}”` : placeName(index, at)}</Item>}
      <InfoItem select={entry.id} />
      <HomeItem entry={entry} thing={f} />
      <PinItem entry={entry} />
      <Line />
      {b.canRename(entry) && <Item icon={Edit02Icon} shortcut="f2" onSelect={() => b.rename(entry)}>Rename…</Item>}
      {canMove(index, f) && <Item icon={FolderExportIcon} onSelect={() => b.move(entry)}>Move to…</Item>}
      {/* A copy on its host: a duplicate, or into a fork of its app on this device (Alto asks before that one). */}
      {owner && inCloud && <Item icon={Copy01Icon} onSelect={() => b.fork(f)}>Duplicate</Item>}
      {owner && inCloud && downloadsFiles(index) && <Item icon={Download01Icon} onSelect={() => b.download(f)}>Download a copy</Item>}
      {f.forks?.map((fork) => (
        <Item key={fork.did} icon={GitForkIcon} onSelect={() => b.fork(f, fork.did)}>Fork into {fork.name}…</Item>
      ))}
      {(inCloud || f.url || f.openWeb) && <Line />}
      {inCloud && <Item icon={UserAdd01Icon} onSelect={() => b.share(f)}>Share…</Item>}
      {f.url && <Item icon={Link01Icon} onSelect={() => b.copyLink(f)}>Copy link</Item>}
      {f.openWeb && <Item icon={SquareLock02Icon} onSelect={() => b.closeWeb(f)}>Close to the web</Item>}
      <DropItem entry={entry} />
    </>
  );
}

/** What can be done with the place itself. */
function PlaceItems() {
  const b = useBrowse();
  const narrow = useNarrow();
  return (
    <>
      <NewItems named />
      {b.openStore && <Item icon={DiscoverCircleIcon} onSelect={b.openStore}>Open {STORE_NAME}</Item>}
      <Line />
      <Sub icon={VIEWS.find((v) => v.value === b.view)!.icon} label="View" width={180}>
        <ViewItems />
      </Sub>
      {!b.query && (
        <Sub icon={SortByDown02Icon} label="Sort" width={180}>
          <SortItems />
        </Sub>
      )}
      {/* On a phone the bar's alone: a third menu has nowhere to go there. */}
      {!narrow && canFilter(b) && (
        <Sub icon={FilterIcon} label="Filter">
          <FilterItems />
        </Sub>
      )}
      <Line />
      <InfoItem select="" />
      {b.view !== "gallery" && b.entries.length > 1 && <Item icon={CursorRectangleSelection01Icon} shortcut="mod+a" onSelect={() => b.mark(b.entries.map((e) => e.id))}>Select all</Item>}
      {b.place.at === "trash" && b.trash.length > 0 && (
        <>
          <Line />
          <Item icon={Delete02Icon} danger onSelect={b.emptyTrash}>Empty Trash…</Item>
        </>
      )}
    </>
  );
}

interface Doing {
  icon: AnyIcon;
  label: string;
  /** Its short name, for a button. */
  word: string;
  /** Why it can't be done with these. */
  not?: string;
  danger?: boolean;
  run: () => void;
}
/** The first things to do with what is selected, one or several: always the same ones, and one that can't be done says why. */
function useDoings(entries: Entry[]): Doing[] {
  const b = useBrowse();
  const index = b.index;
  if (!index || !entries.length) return [];
  const [only] = entries.length === 1 ? entries : [];
  // One alone may be left too, and says so as it does in its own menu.
  const drop = only ? dropWord(only) : dropWordOf(index, entries);
  const dropping: Doing = {
    icon: dropIcon(drop ?? ""),
    label: !drop || entries.every((e) => e.kind === "folder") ? (drop ?? "Delete") : `${drop}…`,
    word: drop ?? "Delete",
    not: drop ? undefined : dropsNot(entries),
    danger: true,
    run: () => (only ? b.remove(only) : b.removeAll(entries)),
  };
  if (entries.every((e) => e.kind === "trashed")) return [{ icon: Undo02Icon, label: "Put back", word: "Put back", run: () => b.putBackAll(entries) }, dropping];
  const kept = pinsIn(index);
  const pinnable = entries.filter((e) => canPin(index, e));
  const on = pinnable.length > 0 && pinnable.every((e) => kept!.includes(e.id));
  // In Applications nothing moves, and what isn't here can be added.
  const apps = entries.flatMap((e) => (e.kind === "app" ? [e.app] : []));
  const adding = apps.filter((a) => a.away && !a.soon);
  const adds = b.place.at === "apps" && entries.every((e) => e.kind === "app" || e.kind === "draft");
  return [
    ...(kept
      ? [{ icon: PinIcon, label: on ? "Unpin" : "Pin", word: on ? "Unpin" : "Pin", not: pinnable.length ? undefined : "Only files, folders and apps can be pinned", run: () => pinnable.forEach((e) => kept.includes(e.id) === on && b.pin(e, !on)) }]
      : []),
    adds
      ? { icon: Add01Icon, label: "Add to your apps", word: "Add", not: adding.length ? undefined : apps.some((a) => a.soon) ? "It has no build yet" : apps.length ? "Already in your apps" : "A draft is added from its own page", run: () => b.addApps(adding) }
      : { icon: FolderExportIcon, label: "Move to…", word: "Move", not: sharedTargets(index, entries) ? undefined : movesNot(index, entries), run: () => (only ? b.move(only) : b.moveAll(entries)) },
    dropping,
  ];
}

/** What can be done with several things at once. What only some of them can have done says how many it is for. */
function SeveralItems({ entries }: { entries: Entry[] }) {
  const b = useBrowse();
  const panels = usePanels();
  const index = b.index!;
  const doings = useDoings(entries);
  const part = (some: unknown[]) => (some.length < entries.length ? `${some.length} of ${entries.length}` : undefined);
  const homes = entries.filter((e) => e.kind === "file" || e.kind === "folder" || (e.kind === "app" && homeable(index, e.app)));
  const off = takesOffHome(index) && homes.every((e) => onHome(e.kind === "folder" ? e.folder : e.kind === "app" ? e.app : (e as FileEntry).file));
  const files = entries.flatMap((e) => (e.kind === "file" ? [e.file] : []));
  const mine = files.filter((f) => ownsFile(index, f) && f.host === "cloud" && !f.install && !f.workspace);
  const linked = files.filter((f) => f.url);
  return (
    <>
      {!panels.isOpen("right") && <Item icon={InformationCircleIcon} onSelect={() => (b.showTab(""), panels.toggle("right"))}>Get info</Item>}
      {homes.length > 0 && <Item icon={Home01Icon} end={part(homes)} onSelect={() => b.homeAll(homes, !off)}>{off ? "Remove from Home" : "Add to Home"}</Item>}
      {doings.map((d) => !d.danger && !d.not && <Item key={d.label} icon={d.icon} end={d.icon === PinIcon ? part(entries.filter((e) => canPin(index, e))) : undefined} onSelect={d.run}>{d.label}</Item>)}
      {mine.length > 0 && <Item icon={Copy01Icon} end={part(mine)} onSelect={() => b.forkAll(mine)}>Duplicate</Item>}
      {mine.length > 0 && downloadsFiles(index) && <Item icon={Download01Icon} end={part(mine)} onSelect={() => b.downloadAll(mine)}>Download copies</Item>}
      {linked.length > 0 && <Item icon={Link01Icon} end={part(linked)} onSelect={() => b.copyLinks(linked)}>{linked.length > 1 ? "Copy links" : "Copy link"}</Item>}
      <Item icon={Cancel01Icon} shortcut="esc" onSelect={() => b.mark([])}>Deselect</Item>
      {doings.map((d) => d.danger && !d.not && (
        <Fragment key={d.label}>
          <Line />
          <Item icon={d.icon} danger shortcut="mod+delete" onSelect={d.run}>{d.label}</Item>
        </Fragment>
      ))}
    </>
  );
}

/** What can be done with what is selected, else with the page. */
function MenuItems() {
  const { picked, several } = useBrowse();
  if (several.length) return <SeveralItems entries={several} />;
  return picked ? <EntryItems entry={picked} /> : <PlaceItems />;
}

// --- One thing in a view

/**
 * What makes an element one of the pane's things. `column`: in the columns, the folder its column lists: a press on a
 * row of another column goes to that column's folder, with the row selected. `tapPicks`: a tap selects on a touch screen
 * too, where the view has another way to open.
 */
function useOption(entry: Entry, lead: boolean, { column, tapPicks }: { column?: string; tapPicks?: boolean } = {}) {
  const b = useBrowse();
  const panels = usePanels();
  const narrow = useNarrow();
  const on = b.marked.includes(entry.id);
  /** Whether a press takes it in among the selected, or lets it go: with Shift or ⌘, and not in the gallery, which shows one. */
  const turns = (e: MouseEvent) => chooses(e) && b.view !== "gallery" && b.entries.includes(entry);
  const pick = () => {
    if (b.selected === entry.id) return;
    if (column === undefined || entry.kind === "app" || entry.kind === "draft" || (b.place.at === "folder" && column === b.place.folder)) b.select(entry.id);
    else b.go({ at: "folder", host: "folder" in entry ? entry.folder.host : entry.file.host, folder: column }, entry.id);
  };
  return {
    role: "option",
    "data-id": entry.id,
    tabIndex: lead ? 0 : -1,
    "aria-selected": on,
    "data-over": b.over === entry.id || undefined,
    // Focus selects one alone, so such a press gives it none.
    onMouseDown: (e: MouseEvent) => void (turns(e) && e.preventDefault()),
    onClick: (e: MouseEvent<HTMLElement>) => {
      if (turns(e)) return b.mark(on ? b.marked.filter((id) => id !== entry.id) : [...b.marked, entry.id]);
      if (touch && !tapPicks && entry.kind !== "trashed") return b.open(entry);
      pick();
      e.currentTarget.focus({ preventScroll: true });
      // On a narrow page the panel is a sheet, over the gallery's own large one.
      if (!("folder" in entry) && !panels.isOpen("right") && !(narrow && b.view === "gallery")) panels.toggle("right");
    },
    onFocus: (e: { target: EventTarget; currentTarget: EventTarget }) => void (e.target === e.currentTarget && !on && pick()),
    ...b.dragOf(entry),
    ...("folder" in entry ? b.dropOn(entry.id, entry.folder.host, entry.folder.id) : {}),
  } as const;
}

/**
 * A double press opens the thing its first press was on. The first one opens the Info panel, which can move something
 * else, or a sheet, under the second.
 */
function useDoublePress() {
  const b = useBrowse();
  const now = useRef(b);
  now.current = b;
  useEffect(() => {
    let first: { entry: Entry; x: number; y: number; at: number } | undefined;
    let opened = false;
    // As it goes down, before a sheet's backdrop takes it: there it is never a click, or a second one.
    const down = (e: globalThis.PointerEvent) => {
      opened = !!first && e.button === 0 && e.timeStamp - first.at < 500 && Math.hypot(e.clientX - first.x, e.clientY - first.y) < 6;
      if (!opened) return;
      e.preventDefault();
      e.stopPropagation();
      now.current.open(first!.entry);
      first = undefined;
    };
    const press = (e: globalThis.MouseEvent) => {
      // Its second press's own click, which the keyboard's never is (`detail` 0): that one goes through, whatever came before.
      const second = opened && e.detail > 0;
      opened = false;
      if (second) return e.preventDefault(), e.stopPropagation();
      const at = e.target as Element;
      const id = !chooses(e) && !at.closest("button, a") && at.closest<HTMLElement>(".pane [data-id]")?.dataset.id;
      const { entries, index } = now.current;
      const entry = id ? (entries.find((one) => one.id === id) ?? (index && entryOf(index, id))) : undefined;
      first = entry && { entry, x: e.clientX, y: e.clientY, at: e.timeStamp };
    };
    addEventListener("pointerdown", down, true);
    addEventListener("click", press, true);
    return () => (removeEventListener("pointerdown", down, true), removeEventListener("click", press, true));
  }, []);
}

/** The one thing in the tab order: the selected one when it is among these, else the first. */
const leadOf = (entries: Entry[], selected: string) => (entries.some((e) => e.id === selected) ? selected : entries[0]?.id);

/** Things in the groups their order makes, each under its name. What Search found is best match first, so it has none. */
function Grouped({ entries, children }: { entries: Entry[]; children: (entry: Entry) => ReactNode }) {
  const b = useBrowse();
  if (b.query) return entries.map(children);
  return groupsOf(b.index!, entries, b.order.by).map(({ label, entries }) =>
    label ? (
      <div key={label} className="group" role="group" aria-label={label}>
        <p aria-hidden>{label}</p>
        {entries.map(children)}
      </div>
    ) : (
      <Fragment key="">{entries.map(children)}</Fragment>
    ),
  );
}

function Tile({ entry, lead }: { entry: Entry; lead: boolean }) {
  return (
    <div className="tile" {...useOption(entry, lead)}>
      <Glyph entry={entry} size={48} />
      <span className="tile-name">
        <Name entry={entry} />
      </span>
      <SharedMark entry={entry} brief />
    </div>
  );
}

function Tiles() {
  const b = useBrowse();
  const lead = leadOf(b.entries, b.selected);
  return (
    <ScrollFade className="pane-scroll">
      <div className="tiles" role="listbox" aria-multiselectable aria-label={b.query ? "Found" : placeName(b.index, b.place)}>
        <Grouped entries={b.entries}>{(entry) => <Tile key={entry.id} entry={entry} lead={entry.id === lead} />}</Grouped>
      </div>
    </ScrollFade>
  );
}

/** For a control in a row, or over the rows: what happens in it or in its menu bubbles through here, and is no press on the row or beside it. */
const APART: HTMLAttributes<HTMLElement> = {
  onClick: (e) => e.stopPropagation(),
  onPointerDown: (e) => e.stopPropagation(),
  onContextMenu: (e) => void (e.currentTarget.contains(e.target as Node) || e.stopPropagation()),
};

/** What a right press on it has, at the end of its row, for who doesn't know of that press. */
function MoreButton({ entry, lead, option }: { entry: Entry; lead: boolean; option: RefObject<HTMLElement | null> }) {
  const b = useBrowse();
  // On one of several, it is for them all.
  const name = b.several.includes(entry) ? items(b.several.length) : entry.name;
  return (
    <span {...APART}>
      <Menu
        label={name}
        align="end"
        width={220}
        // A row that has the focus is selected (useOption): one let go of here, by Deselect, doesn't get it back.
        refocus={() => (option.current?.getAttribute("aria-selected") === "true" ? option.current : null)}
        onOpenChange={(open) => void (open && !b.marked.includes(entry.id) && b.select(entry.id))}
        // The one in the tab order is the selected thing's, or the first one's: as the things' own.
        trigger={<IconButton icon={MoreHorizontalIcon} label={`More for ${name}`} tabIndex={lead ? 0 : -1} />}
      >
        <MenuItems />
      </Menu>
    </span>
  );
}

function ListItem({ entry, lead }: { entry: Entry; lead: boolean }) {
  const b = useBrowse();
  const option = useRef<HTMLDivElement>(null);
  return (
    <div className="item" ref={option} {...useOption(entry, lead)}>
      <Glyph entry={entry} size={36} />
      <span className="row-words">
        <span className="row-title">
          <span>
            <Name entry={entry} />
          </span>
          <SharedMark entry={entry} lead={lead} />
        </span>
        <span className="item-line">{(!inApps(b) && entry.kind === "app" && entry.app.description) || lineOf(b, entry)}</span>
      </span>
      <MoreButton entry={entry} lead={lead} option={option} />
    </div>
  );
}

/** A list, in two columns where there is room: each thing's picture, its name and a line about it. */
function List() {
  const b = useBrowse();
  const lead = leadOf(b.entries, b.selected);
  return (
    <ScrollFade className="pane-scroll">
      <div className="list" role="listbox" aria-multiselectable aria-label={b.query ? "Found" : placeName(b.index, b.place)}>
        <Grouped entries={b.entries}>{(entry) => <ListItem key={entry.id} entry={entry} lead={entry.id === lead} />}</Grouped>
      </div>
    </ScrollFade>
  );
}

/** A checkbox leaves the focus where it is, but not on a row: a menu that closes gives it back there, which would select that row alone. */
const letGo = () => void (document.activeElement?.matches(".row") && (document.activeElement as HTMLElement).blur());

function Row({ entry, lead, columns, line }: { entry: Entry; lead: boolean; columns: Column[]; line?: boolean }) {
  const b = useBrowse();
  const option = useRef<HTMLDivElement>(null);
  const on = b.marked.includes(entry.id);
  return (
    <div className="row" ref={option} {...useOption(entry, lead)}>
      <span className="row-start">
        <span {...APART}>
        {/* The row says itself whether it is selected, and is the tab stop. */}
        <Checkbox label={`Select ${entry.name}`} checked={on} tabIndex={-1} onChange={() => (letGo(), b.mark(on ? b.marked.filter((id) => id !== entry.id) : [...b.marked, entry.id]))} />
      </span>
      <span className="row-name">
        <Glyph entry={entry} size={20} />
        <span className="row-words">
          <span className="row-title">
            <span>
              <Name entry={entry} />
            </span>
            {/* These have columns of their own, where there is room for any. */}
            {line && <SharedMark entry={entry} lead={lead} />}
          </span>
          <span className="row-meta">{lineOf(b, entry)}</span>
        </span>
      </span>
      </span>
      {columns.map((column) => (
        <span key={column.id} className="row-cell" data-column={column.id}>
          {column.cell(entry, lead)}
        </span>
      ))}
      <span className="row-end">
        <MoreButton entry={entry} lead={lead} option={option} />
      </span>
    </div>
  );
}

/** What is over a column: a press opens what can be done with it. `beside`: the columns shown on each side of it, which the name has none of. */
function Head({ column, beside, onHide }: { column: Column; beside?: [Column | undefined, Column | undefined]; onHide?: () => void }) {
  const b = useBrowse();
  const { id, label, sort } = column;
  const button = useRef<HTMLButtonElement>(null);
  const { by, back } = b.order;
  // What Search found is best match first.
  const sorted = !b.query && sort?.value === by;
  /** Whether a way runs up: A to Z does, and the oldest or the smallest first. */
  const up = (back: boolean) => (sort!.value === "size" || sort!.value === "date") === back;
  const filter = column.filter?.map((by) => b.choices.find((c) => c.by === by)).find((c) => c && offers(b, c));
  const move = (to: Column | undefined, after: number) => {
    const order = orderOf(b).filter((one) => one !== id);
    order.splice(order.indexOf(to!.id as ColumnId) + after, 0, id as ColumnId);
    b.setColumns({ ...b.columns, order });
  };
  return (
    <Menu
      label={label}
      width={200}
      // Not back to a row, which that would select.
      refocus={() => button.current}
      trigger={
        <button ref={button} type="button" className="head-btn" aria-label={sorted ? `${label}, ${sort!.ways[back ? 1 : 0]}` : label}>
          <span>{label}</span>
          {sorted && <Icon name={up(back) ? ArrowUp02Icon : ArrowDown02Icon} size={14} />}
        </button>
      }
    >
      {sort?.ways.map((way, i) => (
        <Item key={way} icon={up(i === 1) ? ArrowUp02Icon : ArrowDown02Icon} checked={sorted && back === (i === 1)} disabled={!!b.query} onSelect={() => b.setOrder({ by: sort.value, back: i === 1 })}>
          {way}
        </Item>
      ))}
      {filter && (
        <>
          {sort && <Line />}
          <Sub icon={FilterIcon} label={(b.filter[filter.by] ?? []).length ? "Filter, on" : "Filter"}>
            <ChoiceItems of={filter} />
          </Sub>
        </>
      )}
      {beside && (
        <>
          {(sort || filter) && <Line />}
          <Item icon={ArrowLeft02Icon} disabled={!beside[0]} onSelect={() => move(beside[0], 0)}>Move left</Item>
          <Item icon={ArrowRight02Icon} disabled={!beside[1]} onSelect={() => move(beside[1], 1)}>Move right</Item>
          <Item icon={ViewOffIcon} onSelect={onHide}>Hide column</Item>
        </>
      )}
    </Menu>
  );
}

/** A table: a column for each thing there is to say, each with a menu of its own. Its name and menu stay as the rest scroll sideways. It has pages (TableFoot). */
function Rows() {
  const b = useBrowse();
  const table = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const chooser = () => head.current?.querySelector<HTMLElement>(".row-end button") ?? null;
  /** Whether there are columns past either side of what is seen. */
  const [sides, setSides] = useState({ before: false, after: false });
  const { all, shown, line, style } = useColumns(b, table);
  const { at, size } = b.page;
  const entries = b.entries.slice(at * size, (at + 1) * size);
  useLayoutEffect(() => {
    const self = table.current!.querySelector<HTMLElement>(".pane-scroll")!;
    const measure = () => {
      const from = Math.abs(self.scrollLeft);
      const now = { before: from > 0, after: self.scrollWidth - self.clientWidth - from > 1 };
      setSides((had) => (had.before === now.before && had.after === now.after ? had : now));
    };
    measure();
    self.addEventListener("scroll", measure, { passive: true });
    const watch = new ResizeObserver(measure);
    watch.observe(self);
    watch.observe(self.firstElementChild!);
    return () => (self.removeEventListener("scroll", measure), watch.disconnect());
  }, []);
  const lead = leadOf(entries, b.selected);
  const chosen = entries.filter((e) => b.marked.includes(e.id)).length;
  // Another page starts at its top. The first one drawn may be scrolled still, after a reload.
  const was = useRef(at);
  useLayoutEffect(() => {
    if (was.current !== at) table.current!.querySelector(".pane-scroll")!.scrollTop = 0;
    was.current = at;
  }, [at]);
  const { off } = b.columns;
  const turn = (id: ColumnId) => b.setColumns({ ...b.columns, off: off.includes(id) ? off.filter((o) => o !== id) : [...off, id] });
  const every = chosen === entries.length;
  /** All on this page, or none of them. What is selected on another stays so. */
  const turnAll = () => {
    const others = b.marked.filter((id) => !entries.some((e) => e.id === id));
    letGo();
    b.mark(every ? others : [...others, ...entries.map((e) => e.id)]);
  };
  return (
    <div className="rows" ref={table} data-line={line} style={style}>
      <ScrollFade className="pane-scroll" data-before={sides.before || undefined} data-after={sides.after || undefined}>
        <div className="rows-head" ref={head} {...APART}>
          <span className="row-start">
            <Checkbox label={`${every ? "Deselect" : "Select"} all${b.page.of > 1 ? " on this page" : ""}`} checked={every} mixed={chosen > 0 && !every} onChange={turnAll} />
            <Head column={{ id: "name", label: "Name", sort: b.sorts[0], least: 0, track: "", cell: () => "" }} />
          </span>
          {shown.map((column, i) => (
            <Head
              key={column.id}
              column={column}
              beside={[shown[i - 1], shown[i + 1]]}
              // Its own button goes with it, so the focus is on the one that brings it back.
              onHide={() => (turn(column.id as ColumnId), requestAnimationFrame(() => chooser()?.focus({ preventScroll: true })))}
            />
          ))}
          <span className="row-end">
            <Menu label="Columns" align="end" width={180} refocus={chooser} trigger={<IconButton icon={LayoutTable01Icon} label="Columns" />}>
              {all.map(({ id, label }) => (
                <Item key={id} checked={!off.includes(id as ColumnId)} keepOpen onSelect={() => turn(id as ColumnId)}>
                  {label}
                </Item>
              ))}
            </Menu>
          </span>
        </div>
        <div className="rows-body" role="listbox" aria-multiselectable aria-label={b.query ? "Found" : placeName(b.index, b.place)}>
          <Grouped entries={entries}>{(entry) => <Row key={entry.id} entry={entry} lead={entry.id === lead} columns={shown} line={line} />}</Grouped>
        </div>
      </ScrollFade>
    </div>
  );
}

/** Under a table, in place of the path: one pill with its pages, and with what can be done with what is selected. */
export function TableFoot() {
  const b = useBrowse();
  const { page, turnTo } = b;
  const { at, of, size } = page;
  const chosen = b.several.length ? b.several : b.picked ? [b.picked] : [];
  const doings = useDoings(chosen);
  const waiting = b.short === "waiting";
  // What was selected before a reload is known before the things are.
  const n = chosen.length || (b.index ? 0 : b.marked.length);
  const first = at * size + 1;
  const last = Math.min(first + size - 1, b.entries.length);
  const range = `${first === last ? first : `${first}–${last}`}${b.short === "unread" ? "" : ` of ${b.entries.length}`}`;
  const all = b.entries.length < b.total ? `${b.entries.length} of ${items(b.total)}` : b.query ? `${b.total} found` : items(b.total);
  const text = of > 1 || b.short === "unread" ? range : all;
  // With no more than the least a page may have, there is nothing to choose.
  const sized = (b.index ? b.entries.length : b.had.here) > Number(PAGE_SIZES[0]);
  const pages = waiting || (b.entries.length > 0 && (sized || !b.short));
  const note = b.index && unlisted(b.index, { at: "library" }, "");
  return (
    <footer className="table-foot">
      <span className="path-note" role="status">
        {note}
      </span>
      {(pages || n > 0) && (
        <div className="pill">
          {pages && (
            <nav className="table-pages" aria-label="Pages">
              {of > 1 && <IconButton icon={ArrowLeft02Icon} label="Previous page" side="top" disabled={at === 0} onClick={() => turnTo(at - 1)} />}
              <SkeletonReveal loading={waiting} skeleton={<Words width={sized ? 76 : 40} line={16} />}>
                {sized ? (
                  <Menu
                    label="Items at once"
                    side="top"
                    align="center"
                    width={160}
                    tip="Items at once"
                    trigger={
                      <button type="button" className="tb table-size">
                        {text}
                        <Icon name="chevron-down" size={14} />
                      </button>
                    }
                  >
                    {PAGE_SIZES.map((one) => (
                      <Item key={one} checked={one === b.perPage} onSelect={() => b.setPerPage(one)}>
                        {one === "all" ? "All" : one}
                      </Item>
                    ))}
                  </Menu>
                ) : (
                  <span className="table-count">{text}</span>
                )}
              </SkeletonReveal>
              {of > 1 && <IconButton icon={ArrowRight02Icon} label="Next page" side="top" disabled={at >= of - 1} onClick={() => turnTo(at + 1)} />}
            </nav>
          )}
          {n > 0 && (
            <div className="table-chosen" role="toolbar" aria-label="Selected">
              {pages && <span className="pill-line" />}
              <span className="table-count" role="status">
                {n}
                <span> selected</span>
              </span>
              {doings.map((d) => (
                <Tip key={d.icon === PinIcon ? "pin" : d.danger ? "drop" : d.word} label={d.not ?? d.label} shortcut={d.danger && !d.not ? "mod+delete" : undefined} side="top">
                  <button type="button" className={cx("tb", d.danger && "is-danger")} aria-label={d.word} aria-disabled={!!d.not || undefined} onClick={d.not ? undefined : d.run}>
                    <Icon name={d.icon} size={16} />
                    <span>{d.word}</span>
                  </button>
                </Tip>
              ))}
              {chosen.length > 0 && (
                <Menu label={n > 1 ? items(n) : chosen[0]!.name} side="top" align="end" width={220} trigger={<IconButton icon={MoreHorizontalIcon} label="More actions" side="top" />}>
                  <MenuItems />
                </Menu>
              )}
              <IconButton icon={Cancel01Icon} label="Deselect" shortcut="esc" side="top" onClick={() => b.mark([])} />
            </div>
          )}
        </div>
      )}
    </footer>
  );
}

function ColumnRow({ entry, lead, column, open }: { entry: Entry; lead: boolean; column?: string; open?: boolean }) {
  return (
    <div className="column-row" data-open={open || undefined} {...useOption(entry, lead, { column })}>
      <Glyph entry={entry} size={20} />
      <span>
        <Name entry={entry} />
      </span>
      <SharedMark entry={entry} brief />
      {"folder" in entry && <Icon name="chevron-right" size={14} />}
    </div>
  );
}

/**
 * Columns: the host's top, then each folder on the way down to this one, then what the selected thing holds: a folder's
 * things. A list of its own (Library, Recents, what Search found) is one column, and a folder selected in it the next.
 */
function Columns() {
  const b = useBrowse();
  const index = b.index!;
  const place = b.place.at === "folder" && !b.query ? b.place : undefined;
  const levels = place ? ["", ...pathTo(index, place.host, place.folder).map((d) => d.id)] : [];
  const picked = b.picked;
  const next = picked && "folder" in picked ? picked.folder : undefined;
  const all = next ? [...levels, next.id] : levels;
  const host = place?.host ?? next?.host ?? "";
  const lead = leadOf(b.entries, b.selected);
  // Its right end is where the person is: it comes into view as they go deeper.
  const node = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const scroller = node.current?.firstElementChild;
    scroller?.scrollTo({ left: scroller.scrollWidth, behavior: "smooth" });
  }, [all.length, picked?.id]);
  // And stays there as the Info panel takes its room.
  useEffect(() => {
    const scroller = node.current?.firstElementChild;
    if (!scroller) return;
    const sizes = new ResizeObserver(() => scroller.scrollTo({ left: scroller.scrollWidth }));
    sizes.observe(scroller);
    return () => sizes.disconnect();
  }, []);
  return (
    <div className="columns" ref={node}>
      <ScrollFade x>
        {!place && (
          <div className="column" role="listbox" aria-multiselectable aria-label={b.query ? "Found" : placeName(index, b.place)}>
            <Grouped entries={b.entries}>{(entry) => <ColumnRow key={entry.id} entry={entry} lead={entry.id === lead} open={entry.id === picked?.id && !!next} />}</Grouped>
          </div>
        )}
        {all.map((folder, i) => {
          const list = folder === place?.folder ? b.entries : folderInOrder(index, host, folder, b.order);
          const id = `column:${folder}`;
          return (
            <div key={i} className="column" data-folder={folder} role="listbox" aria-multiselectable aria-label={folder ? (index.folders.find((d) => d.host === host && d.id === folder)?.name ?? "") : hostLabel(index, host)} data-over={b.over === id || undefined} {...b.dropOn(id, host, folder)}>
              <Grouped entries={list}>{(entry) => <ColumnRow key={entry.id} entry={entry} lead={entry.id === lead} column={folder} open={entry.kind === "folder" && entry.folder.id === all[i + 1]} />}</Grouped>
              {!list.length && <p className="column-none">Empty</p>}
            </div>
          );
        })}
      </ScrollFade>
    </div>
  );
}

function Thumb({ entry, lead, shown }: { entry: Entry; lead: boolean; shown: boolean }) {
  return (
    <div className="thumb" data-open={shown || undefined} {...useOption(entry, lead, { tapPicks: true })}>
      <Glyph entry={entry} size={40} />
      <span>
        <Name entry={entry} />
      </span>
    </div>
  );
}

/** What a double press does, or the way out of Trash. */
function MainButton({ entry, className }: { entry: Entry; className: string }) {
  const b = useBrowse();
  return (
    <button type="button" className={className} disabled={entry.kind === "app" && entry.app.soon} onClick={() => (entry.kind === "trashed" ? b.putBack(entry.file) : b.open(entry))}>
      {entry.kind === "trashed" ? "Put back" : "Open"}
    </button>
  );
}

/** Scrolls a gallery's strip to what is shown. */
const center = (strip: HTMLElement, behavior: ScrollBehavior) => strip.querySelector("[data-open]")!.scrollIntoView({ inline: "center", block: "nearest", behavior });

/** A gallery: the selected thing large, the first one until there is one, over a strip of everything here. */
function Gallery() {
  const b = useBrowse();
  const lead = leadOf(b.entries, b.selected);
  const at = b.entries.findIndex((e) => e.id === lead);
  const shown = b.entries[at]!;
  // The strip keeps what is shown in its middle: it glides there from thing to thing and as the order changes, and starts there in another place.
  const strip = useRef<HTMLDivElement>(null);
  const where = b.query ? `?${b.query}` : JSON.stringify(b.place);
  const was = useRef("");
  useLayoutEffect(() => {
    center(strip.current!, was.current === where ? "smooth" : "instant");
    was.current = where;
  }, [lead, at, where]);
  // And as the Info panel takes its room.
  useEffect(() => {
    const sizes = new ResizeObserver(() => center(strip.current!, "smooth"));
    sizes.observe(strip.current!);
    return () => sizes.disconnect();
  }, []);
  return (
    <div className="gallery">
      <div className="gallery-stage" data-id={shown.id}>
        <Glyph entry={shown} size={144} />
        <h3>
          <Name entry={shown} />
        </h3>
        <p>{lineOf(b, shown)}</p>
        <span className="gallery-shared">
          <SharedMark entry={shown} lead />
        </span>
        <MainButton entry={shown} className="outline-btn" />
      </div>
      <div className="gallery-strip" ref={strip}>
        <ScrollFade x>
          <div className="thumbs" role="listbox" aria-orientation="horizontal" aria-label={b.query ? "Found" : placeName(b.index, b.place)}>
            {b.entries.map((entry) => (
              <Thumb key={entry.id} entry={entry} lead={entry.id === lead} shown={entry.id === lead} />
            ))}
          </div>
        </ScrollFade>
      </div>
    </div>
  );
}

// --- The Info panel: what a thing looks like, then what there is to say about it.

/** A row, as a settings page has them: what it is, with more to say of it under that (`note`), then what it is set to or what changes it. */
const Fact = ({ name, icon, note, children }: { name: string; icon?: IconSvgElement; note?: ReactNode; children?: ReactNode }) => (
  <div>
    {icon && <Icon name={icon} size={18} />}
    <dt>
      {name}
      {note && <small>{note}</small>}
    </dt>
    <dd>{children}</dd>
  </div>
);
const Facts = ({ label, children }: { label: string; children: ReactNode }) => (
  <Part label={label}>
    <dl>{children}</dl>
  </Part>
);
const partOpen = (label: string) => kept<boolean>(`info:${label}`) ?? true;
/** A part of the Info panel, under a name that folds it. One folded stays so for everything it is about, and after a reload. `count`: how many it lists, null while that is still read. */
function Part({ label, count, children }: { label: string; count?: number | null; children: ReactNode }) {
  const [open, setOpen] = useState(() => partOpen(label));
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <h4>
        <button type="button" id={id} aria-expanded={open} onClick={() => (setOpen(!open), keep(`info:${label}`, !open))}>
          {label}
          {count !== undefined && <small>{count ?? <Skeleton width={8} />}</small>}
          <Icon name="chevron-right" size={14} />
        </button>
      </h4>
      <Fold open={open}>{children}</Fold>
    </section>
  );
}

/** Whether a dialog that `slot` isn't in is open, or a menu over the box it is in. */
function useCovered(slot: RefObject<HTMLElement | null>) {
  const [covered, setCovered] = useState(false);
  useEffect(() => {
    const over = (el: Element) => {
      if (el.contains(slot.current)) return false;
      if (!el.matches(".menu")) return true;
      const [a, b] = [el, slot.current!.parentElement!].map((x) => x.getBoundingClientRect()) as [DOMRect, DOMRect];
      return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    };
    const look = () => slot.current && setCovered([...document.querySelectorAll(`.menu:popover-open, ${MODAL}`)].some(over));
    // A menu has its place a moment after it opens.
    const toggled = () => (look(), requestAnimationFrame(look));
    // One taken out of the page while it is open says nothing as it goes.
    const gone = new MutationObserver(look);
    gone.observe(document.body, { childList: true, subtree: true });
    document.addEventListener("toggle", toggled, true);
    look();
    return () => (gone.disconnect(), document.removeEventListener("toggle", toggled, true));
  }, [slot]);
  return covered;
}

/**
 * The file itself, live, in its own app: at its key after "see:" only to see (files.ts seenAt), after "use:" to use (opensHere). Alto lays
 * that app's page over this one, so it steps aside for a menu or a dialog, or while `away`, and it starts once the panel
 * is still and the person has stopped on the file. Aside it keeps its size, so its page doesn't move.
 */
export function LiveFile({ address, away = false }: { address: string; away?: boolean }) {
  const slot = useRef<HTMLDivElement>(null);
  const aside = useCovered(slot) || away;
  useEffect(() => {
    let shown: { remove(): void } | undefined;
    const start = setTimeout(() => (shown = alto.embedFile(slot.current!, address)), 350);
    return () => (clearTimeout(start), shown?.remove());
  }, [address]);
  // Alto follows the slot as it scrolls or sizes, and this is neither, nor is what is over it in Info coming in.
  useLayoutEffect(() => void slot.current!.dispatchEvent(new Event("scroll")), [aside]);
  useEffect(() => {
    const over = slot.current!.closest(".info-about > div");
    if (!over) return;
    const moved = new ResizeObserver(() => slot.current?.dispatchEvent(new Event("scroll")));
    moved.observe(over);
    return () => moved.disconnect();
  }, []);
  return <div ref={slot} className="preview-live" data-aside={aside || undefined} />;
}

/** Whether it is in the sidebar's Pinned, and a press away from it. */
function PinToggle({ entry }: { entry: Entry }) {
  const b = useBrowse();
  const on = pinsIn(b.index!)!.includes(entry.id);
  return (
    <Tip label={on ? "Unpin" : "Pin"} side="top">
      <LikeButton icon={PinIcon} liked={on} label={`${on ? "Unpin" : "Pin"} ${entry.name}`} onChange={(next) => b.pin(entry, next)} />
    </Tip>
  );
}

/** The Info tab, about what is selected, else about the place: its picture, its name and who it is by, staying at the top, then the file itself or the app's sandbox and what there is to say, scrolling under them, and at the foot what forks an app and what takes a thing away. */
export function Info() {
  const b = useBrowse();
  // What was selected before a reload is known once its file is listed.
  const waiting = !b.failed && (!b.index || (!!b.selected && !b.picked && b.short === "waiting"));
  return (
    <SkeletonReveal loading={waiting} skeleton={<InfoSkeleton />}>
      <InfoOf />
    </SkeletonReveal>
  );
}

function InfoSkeleton() {
  const b = useBrowse();
  return (
    <div className="info">
      <div className="info-head">
        <Skeleton width={56} height={56} radius={14} />
        <div>
          <Words width={112} line={22} />
          <Words width={64} />
        </div>
      </div>
      {/* A list such as Library has nothing more to say. */}
      {(b.selected || b.place.at === "folder") && (
        <div className="info-about">
          <div>
            {b.selected && (b.had.sandbox || b.had.preview) && (
              <div className="sandbox is-waiting">
                <div className="sandbox-bar">
                  <Skeleton width={b.had.sandbox ? 128 : 96} height={32} radius={16} />
                  {b.had.preview && <Skeleton width={68} height={32} radius={16} />}
                </div>
                <div className="sandbox-box" />
              </div>
            )}
            {b.selected && b.had.sandbox && (
              <div className="info-words">
                <Words width="90%" line={18} />
              </div>
            )}
            <div className="about">
              <PartSkeleton label="Actions" n={2} />
              <PartSkeleton label="Details" n={!b.selected ? 4 : b.had.sandbox ? 5 : 6} />
              {b.selected && b.had.sandbox && <PartSkeleton label="Meta" n={2} />}
            </div>
          </div>
        </div>
      )}
      {b.selected && (
        <div className="info-foot">
          <Skeleton width="100%" height={36} radius={18} />
        </div>
      )}
    </div>
  );
}

/** A part of it, folded if the person left it so. */
const PartSkeleton = ({ label, n }: { label: string; n: number }) => (
  <section>
    <h4>
      <Words width={label.length * 6} line={18} />
    </h4>
    <Fold open={partOpen(label)}>
      <FactsSkeleton n={n} />
    </Fold>
  </section>
);

/** Rows as Facts has them. `noted`: with a line under each name. */
const FactsSkeleton = ({ n, noted, icons }: { n: number; noted?: boolean; icons?: boolean }) => (
  <dl>
    {Array.from({ length: n }, (_, i) => (
      <div key={i}>
        {icons && <Skeleton width={18} height={18} radius={5} />}
        <dt>
          <Words width={56 + ((i * 2) % 3) * 16} />
          {noted && (
            <small>
              <Words width={160 - (i % 2) * 32} line={16} />
            </small>
          )}
        </dt>
        <dd>
          <Words width={48 + (i % 3) * 16} />
        </dd>
      </div>
    ))}
  </dl>
);

function InfoOf() {
  const b = useBrowse();
  const { index } = b;
  const entry = b.picked;
  const seen = index && entry?.kind === "file" ? seenAt(index, entry.file) : undefined;
  // With nothing picked it is about the place: a folder looks as it does in its own.
  const shown = entry ?? (b.index && !b.query && b.place.at === "folder" ? entryOf(b.index, folderId(b.place.host, b.place.folder)) : undefined);
  const by = index && shown && authorOf(index, shown);
  if (b.several.length) return <SeveralInfo entries={b.several} />;
  const drop = entry && dropWord(entry);
  const fork = entry?.kind === "app" && entry.app.forkable ? entry.app : undefined;
  const add = entry?.kind === "app" && entry.app.away && !entry.app.soon ? entry.app : undefined;
  return (
    <div className="info">
      {index && (
        <header className="info-head">
          {shown ? <Glyph entry={shown} size={56} /> : <Plate size={56} icon={b.query ? Search01Icon : placeIcon(b.place)} />}
          <div>
            <h3>{entry ? <Name entry={entry} /> : b.query ? "Search" : placeName(index, b.place)}</h3>
            {by && entry?.kind === "app" && isVerified(entry.app) ? (
              <Verified by={sentence(by.replace(/ ✓$/, ""))} />
            ) : (
              <p>{by ? sentence(by) : shown ? (shown.kind === "location" ? sizeOf(index, shown) : typeOf(shown)) : b.short === "waiting" ? <Skeleton width={44} /> : b.short ? "Not all listed" : b.query ? `${b.total} found` : items(b.total)}</p>
            )}
          </div>
          {shown && canPin(index, shown) && <PinToggle key={shown.id} entry={shown} />}
        </header>
      )}
      <ScrollFade className="info-about">
        {entry?.kind === "file" && seen && <FilePreview key={entry.id} entry={entry} address={seen} />}
        {entry?.kind === "app" && hasSandbox(entry.app) && <Sandbox key={entry.id} app={entry.app} />}
        {entry?.kind === "app" && entry.app.description && <p className="info-words">{entry.app.description}</p>}
        <About entry={entry} place={shown} />
      </ScrollFade>
      {(fork || drop || add) && (
        <footer className="info-foot">
          {add && (
            <button type="button" className="solid-btn" onClick={() => b.addApps([add])}>
              <Icon name={Add01Icon} />
              Add to your apps
            </button>
          )}
          {fork && (
            <button type="button" className="muted-btn" onClick={() => b.forkApp(fork)}>
              <Icon name={GitForkIcon} />
              Fork
            </button>
          )}
          {drop && (
            <button type="button" className="solid-btn is-danger" onClick={() => b.remove(entry!)}>
              <Icon name={dropIcon(drop)} />
              {drop}
            </button>
          )}
        </footer>
      )}
    </div>
  );
}

/** What there is to say of it, and who is in it. With no entry it is about the place: `place`, where that is a thing too. */
function About({ entry, place }: { entry: Entry | undefined; place: Entry | undefined }) {
  const b = useBrowse();
  const index = b.index;
  if (!index) return null;
  const within = entry?.kind === "file" ? peopleIn(entry.file) : undefined;
  return (
    <div className="about">
      <Details entry={entry ?? place} picked={!!entry} />
      {within && (
        <Part label="People" count={within.count}>
          <ul aria-label="People">
            {within.people.map((p, i) => (
              <li key={i}>
                <Avatar name={p.name} image={p.image} size={24} />
                <span>
                  {p.name}
                  {p.you && <small> (you)</small>}
                </span>
                <small>{ROLES[p.role]}</small>
              </li>
            ))}
          </ul>
          {within.count > within.people.length && <p>And {within.count - within.people.length} more</p>}
        </Part>
      )}
    </div>
  );
}

/** A fact that is somewhere to go: its picture and its name, a press away. */
function Goes({ icon, onClick, children }: { icon: ReactNode; onClick?: () => void; children: ReactNode }) {
  const { closeSheet } = usePanels();
  const inside = (
    <>
      {icon}
      <span>{children}</span>
    </>
  );
  return onClick ? (
    <button type="button" className="about-goes" onClick={() => (onClick(), closeSheet())}>
      {inside}
    </button>
  ) : (
    <span className="about-goes">{inside}</span>
  );
}

/** When something was, to the minute. */
const When = ({ name, note, at }: { name: string; note?: string; at: number }) => (
  <Fact name={name} note={note}>
    <time dateTime={new Date(at).toISOString()}>{new Date(at).toLocaleString("en", { dateStyle: "medium", timeStyle: "short" })}</time>
  </Fact>
);
/** Who an app is by, with the mark that Alto checked it. */
const Verified = ({ by }: { by: string }) => (
  <div className="info-by">
    <span>{by}</span>
    <Tip label={`Verified: signed by ${by.replace(/^by /i, "")}`}>
      <span role="img" aria-label="Verified">
        <Icon name={CheckmarkBadge01Icon} size={16} />
      </span>
    </Tip>
  </div>
);
/** What may be too long for its row, such as an ID: its start, and all of it in its tooltip. */
const Long = ({ children, href }: { children: string; href?: string }) => (
  <Tip label={children} side="top">
    {href ? (
      <a className="about-long" href={href} target="_blank" rel="noopener noreferrer">
        {children.replace(/^https:\/\//, "")}
      </a>
    ) : (
      <span className="about-long">{children}</span>
    )}
  </Tip>
);

/** The folder a thing is in, and the others it could be in: choosing one moves it there. */
function FolderPick({ entry, host, folder, unsaved }: { entry: Entry; host: string; folder: string; unsaved?: boolean }) {
  const b = useBrowse();
  const targets = moveTargets(b.index!, host, entry.kind === "folder" ? entry.folder.id : undefined).map((t) => (t.value ? t : { ...t, label: "None" }));
  const now = unsaved ? undefined : targets.find((t) => t.value === folder);
  return (
    <Menu
      label="Folder"
      align="end"
      trigger={
        <button type="button" className="outline-btn" aria-label={`Folder: ${now?.label ?? "not saved yet"}`}>
          {now && <TargetIcon folder={now.folder} />}
          <span>{now ? (now.folder?.name ?? now.label) : "Choose"}</span>
          <Icon name="chevron-down" size={14} />
        </button>
      }
    >
      {targets.map((t) => (
        <Item key={t.value} media={<TargetIcon folder={t.folder} />} checked={t === now} onSelect={() => t !== now && b.moveTo(entry, t.value)}>
          {t.label}
        </Item>
      ))}
    </Menu>
  );
}
const TargetIcon = ({ folder }: { folder?: IndexedFolder }) => (folder ? <Picture src={folderPicture({ color: folder.color })} size={16} /> : null);

/** Things in the Info panel, each a press away from what `onPress` does. */
function Things({ entries, onPress }: { entries: Entry[]; onPress: (entry: Entry) => void }) {
  const index = useBrowse().index!;
  return (
    <ul>
      {entries.map((entry) => (
        <li key={entry.id}>
          <button type="button" className="about-file" onClick={() => onPress(entry)}>
            <Glyph entry={entry} size={18} />
            <span>
              <Name entry={entry} />
            </span>
            <small>{endOf(index, entry)}</small>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Info about several things: how many, which, and what takes them all away. */
function SeveralInfo({ entries }: { entries: Entry[] }) {
  const b = useBrowse();
  const drop = dropWordOf(b.index!, entries);
  return (
    <div className="info">
      <header className="info-head">
        <Plate size={56} icon={Files01Icon} />
        <div>
          <h3>{items(entries.length)} selected</h3>
          <p>{countOf(entries)}</p>
        </div>
      </header>
      <ScrollFade className="info-about">
        <div className="about">
          <Part label="Selected" count={entries.length}>
            <Things entries={entries} onPress={(e) => b.select(e.id)} />
          </Part>
        </div>
      </ScrollFade>
      {drop && (
        <footer className="info-foot">
          <button type="button" className="solid-btn is-danger" onClick={() => b.removeAll(entries)}>
            <Icon name={dropIcon(drop)} />
            {drop}
          </button>
        </footer>
      )}
    </div>
  );
}

/** Two rows as Things has them. */
const ThingsSkeleton = () => (
  <ul aria-hidden>
    {[88, 64].map((width) => (
      <li key={width}>
        <Skeleton width={18} height={18} radius={4} />
        <Words width={width} />
        <small>
          <Words width={96} />
        </small>
      </li>
    ))}
  </ul>
);

/** The files of an app, each a press away from open. */
function AppFiles({ app }: { app: ListedApp }) {
  const b = useBrowse();
  const files = appFiles(b.index!, app);
  const awaited = appAwaited(b.index!, app.did);
  const unlisted = appUnlisted(b.index!, app.did);
  return (
    <Part label="Files" count={awaited ? null : unlisted ? undefined : files.length}>
      {files.length ? (
        <Things entries={files} onPress={b.open} />
      ) : awaited ? (
        <ThingsSkeleton />
      ) : (
        <p>{unlisted ?? "No files yet"}</p>
      )}
    </Part>
  );
}

/** The packages an app is built with, each with its logo and version. */
function Dependencies({ app }: { app: ListedApp }) {
  const [read, setRead] = useState<Awaited<ReturnType<typeof dependenciesOf>> | "failed">();
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let gone = false;
    void dependenciesOf(app).then(
      (now) => !gone && setRead(now),
      () => !gone && setRead("failed"),
    );
    return () => {
      gone = true;
    };
  }, [app.key, app.version, tries]);
  if (read === "failed")
    return (
      <Facts label="Dependencies">
        <Fact name="Couldn't read its dependencies">
          <button type="button" className="outline-btn" onClick={() => (setRead(undefined), setTries(tries + 1))}>
            Try again
          </button>
        </Fact>
      </Facts>
    );
  return (
    <Part label="Dependencies" count={!read ? null : read === "unlisted" ? undefined : read.length}>
      <SkeletonReveal loading={!read} skeleton={<ThingsSkeleton />}>
        {read === "unlisted" ? (
          <p>This version doesn't list them</p>
        ) : !read?.length ? (
          <p>No dependencies</p>
        ) : (
          <ul>
            {read.map(({ name, version }) => {
              const logo = logoOf(name);
              return (
                <li key={name}>
                  {logo ? <img className="about-logo" src={logo} alt="" width={18} height={18} draggable={false} /> : <Icon name={PackageIcon} size={18} />}
                  <span>{name}</span>
                  <small>{version}</small>
                </li>
              );
            })}
          </ul>
        )}
      </SkeletonReveal>
    </Part>
  );
}

const CONNECTS = { github: GithubIcon, atproto: AtIcon, server: ServerStack01Icon, site: Globe02Icon };
/** The websites with a mark of their own, by their domain: the first that fits. */
const MARKS: [string, IconSvgElement][] = [
  ["anthropic.com", ClaudeIcon],
  ["claude.com", ClaudeIcon],
  ["openai.com", ChatGptIcon],
  ["generativelanguage.googleapis.com", GoogleGeminiIcon],
  ["googleapis.com", GoogleIcon],
];
const connectsBy = ({ kind, name }: AppConnection) => (kind === "site" && MARKS.find(([domain]) => name === domain || name.endsWith(`.${domain}`))?.[1]) || CONNECTS[kind as keyof typeof CONNECTS];
/** What an app uses outside itself: other apps, each a press away, then accounts, servers and websites. */
function Connections({ app }: { app: ListedApp }) {
  const b = useBrowse();
  const { closeSheet } = usePanels();
  const [read, setRead] = useState<AppConnection[] | "failed">();
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let gone = false;
    const load = () =>
      void connectionsOf(app).then(
        (now) => !gone && setRead(now),
        () => !gone && setRead((had) => (Array.isArray(had) ? had : "failed")),
      );
    load();
    // An account connected in Alto's Settings, over this page, shows here.
    addEventListener("focus", load);
    return () => {
      gone = true;
      removeEventListener("focus", load);
    };
  }, [app.key, app.version, tries]);
  if (read === "failed")
    return (
      <Facts label="Connections">
        <Fact name="Couldn't read its connections">
          <button type="button" className="outline-btn" onClick={() => (setRead(undefined), setTries(tries + 1))}>
            Try again
          </button>
        </Fact>
      </Facts>
    );
  return (
    <Part label="Connections" count={read ? read.length : null}>
      <SkeletonReveal loading={!read} skeleton={<ThingsSkeleton />}>
        {!read?.length ? (
          <p>No connections</p>
        ) : (
          <ul>
            {read.map(({ kind, name, detail, key, icon }) => (
              <li key={`${kind}:${key ?? name}:${detail}`}>
                {kind === "app" ? (
                  <button type="button" className="about-file" onClick={() => (b.go({ at: "apps" }, key), closeSheet())}>
                    <AppPicture app={{ name, icon }} size={18} />
                    <span>{name}</span>
                    <small>{detail}</small>
                  </button>
                ) : (
                  <>
                    <Icon name={connectsBy({ kind, name, detail })} size={18} />
                    <span>{name}</span>
                    <small>{detail}</small>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </SkeletonReveal>
    </Part>
  );
}

/** How many there are on a host, once all of them are here. */
function Count({ host, n }: { host: string; n: number }) {
  const index = useBrowse().index!;
  const place = { at: "folder", host, folder: "" } as const;
  return awaited(index, place, "").length ? <Skeleton width={14} /> : <>{isCounted(index, host) ? n : "Not all listed"}</>;
}

/** What agents can do with a file, through its app, and what it tells them of as it happens. `children`: what goes between the two. */
function Tools({ app, children }: { app: ListedApp; children?: ReactNode }) {
  const can = saysTools(useBrowse().index!);
  const [tools, setTools] = useState(() => toolsKnown(app));
  useEffect(() => {
    if (!can || tools) return;
    let gone = false;
    void readTools(app).then(
      (read) => !gone && setTools(read),
      () => !gone && setTools([]),
    );
    return () => {
      gone = true;
    };
  }, [can, app, tools]);
  if (!can) return children;
  const events = eventsKnown(app);
  const unread = toolCount(app) === null;
  return (
    <>
      <Part label="Tools" count={!tools ? null : unread ? undefined : tools.length}>
        {tools?.length !== 0 && <p>What agents can do in {app.name}</p>}
        <SkeletonReveal loading={!tools} skeleton={<FactsSkeleton n={3} noted icons />}>
          {tools && tools.length > 0 ? (
            <dl>
              {tools.map((t) => (
                <Fact key={t.name} name={toolName(t)} icon={toolIcon(t)} note={toolWords(t)}>
                  {t.does && DOES[t.does]}
                </Fact>
              ))}
            </dl>
          ) : (
            <p>{unread ? "Couldn't be read" : "No tools"}</p>
          )}
        </SkeletonReveal>
      </Part>
      {children}
      <Part label="Events" count={!tools ? null : unread ? undefined : events.length}>
        {events.length > 0 && <p>What {app.name} tells agents of</p>}
        <SkeletonReveal loading={!tools} skeleton={<FactsSkeleton n={1} noted icons />}>
          {events.length > 0 ? (
            <dl>
              {events.map((e) => (
                <Fact key={e.name} name={toolName(e)} icon={eventIcon(e)} note={toolWords(e)} />
              ))}
            </dl>
          ) : (
            <p>{unread ? "Couldn't be read" : "No events"}</p>
          )}
        </SkeletonReveal>
      </Part>
    </>
  );
}

const STATES = { granted: "Allowed", asks: "Asks first", denied: "Not allowed", unread: "Not known" };
const custom = ({ limit, choices }: NonNullable<AppPermission["spend"]>) => choices.every((c) => c.limit !== limit);
/** What an app may use, and what the person answered. One is taken back here; allowing it is for Alto's own prompt, the next time the app asks. */
function Permissions({ app }: { app: ListedApp }) {
  const b = useBrowse();
  const [read, setRead] = useState<AppPermission[]>();
  const [failed, setFailed] = useState<"read" | "change">();
  const here = useRef(true);
  const ask = async (op: Parameters<typeof permissionsOf>[1]) => {
    try {
      const now = await permissionsOf(app, op);
      if (here.current) (setRead(now), setFailed(undefined));
    } catch {
      if (here.current) setFailed(op === "read" ? "read" : "change");
    }
  };
  useEffect(() => {
    here.current = true;
    const again = () => void ask("read");
    again();
    // Alto's Settings, over this page, may have changed them.
    addEventListener("focus", again);
    return () => {
      here.current = false;
      removeEventListener("focus", again);
    };
  }, [app.key, app.version]);
  if (failed === "read" && !read)
    return (
      <Facts label="Permissions">
        <Fact name="Couldn't read its permissions">
          <button type="button" className="outline-btn" onClick={() => void ask("read")}>
            Try again
          </button>
        </Fact>
      </Facts>
    );
  return (
    <Part label="Permissions" count={read ? read.length : null}>
      <SkeletonReveal loading={!read} skeleton={<FactsSkeleton n={2} noted icons />}>
        {failed === "change" && <p role="alert">That wasn't saved. Try again.</p>}
        {!read?.length ? (
          <p>No permissions</p>
        ) : (
          <dl>
            {read.map(({ cap, name, detail, state, spend }) => (
              <Fragment key={name}>
              <Fact name={name} icon={mayIcon({ cap })} note={detail.split(/(?<=\.)\s/)[0]!.replace(/\.$/, "")}>
                {/* One that isn't here has nothing to take back yet. */}
                {state !== "unread" && !app.away ? (
                  <Menu
                    label={name}
                    align="end"
                    trigger={
                      <button type="button" className="outline-btn" aria-label={`${name}: ${STATES[state]}`}>
                        <span>{STATES[state]}</span>
                        <Icon name="chevron-down" size={14} />
                      </button>
                    }
                  >
                    {state === "granted" && <Item checked>{STATES.granted}</Item>}
                    <Item checked={state === "asks"} onSelect={() => state !== "asks" && void ask(`ask=${cap}`)}>
                      {STATES.asks}
                    </Item>
                    <Item checked={state === "denied"} onSelect={() => state !== "denied" && void ask(`off=${cap}`)}>
                      {STATES.denied}
                    </Item>
                  </Menu>
                ) : (
                  STATES[state]
                )}
              </Fact>
              {spend && (
                <Fact name={`${name} spend limit`} icon={DollarCircleIcon} note={spend.spent && `${spend.spent} spent today`}>
                  <Menu
                    label={`${name} spend limit`}
                    align="end"
                    trigger={
                      <button type="button" className="outline-btn" aria-label={`${name} spend limit: ${spend.label}`}>
                        <span>{spend.label}</span>
                        <Icon name="chevron-down" size={14} />
                      </button>
                    }
                  >
                    {spend.choices.map(({ limit, label }) => (
                      <Item key={label} checked={limit === spend.limit} onSelect={() => limit !== spend.limit && void ask(`limit=${limit ?? "none"}`)}>
                        {label}
                      </Item>
                    ))}
                    <Item checked={custom(spend)} onSelect={() => b.askLimit(app, custom(spend) ? String(spend.limit) : "", async (dollars) => setRead(await permissionsOf(app, `limit=${dollars}`)))}>
                      Custom
                    </Item>
                  </Menu>
                </Fact>
              )}
              </Fragment>
            ))}
          </dl>
        )}
      </SkeletonReveal>
    </Part>
  );
}

const CUSTOM = "custom";
/** A channel by the name its publisher gave it, "stable" where it is the only one. */
const channelName = (name: string) => (name === CUSTOM ? "Custom feed URL" : sentence(name));
const MODES = { auto: "Automatic", ask: "Ask first", off: "Off" };
/** How an app gets its updates, and how the last check went. */
function Updates({ app }: { app: ListedApp }) {
  const b = useBrowse();
  const [read, setRead] = useState<AppUpdates | "failed">();
  const [doing, setDoing] = useState<"check" | "install">();
  const here = useRef(true);
  const ask = async (op: Parameters<typeof updatesOf>[1]) => {
    if (op === "check" || op === "install") setDoing(op);
    try {
      const now = await updatesOf(app, op);
      if (here.current) setRead(now);
      // Its version is in the listing.
      if (op === "install") b.load();
    } catch {
      if (here.current) setRead("failed");
    } finally {
      if (here.current) setDoing(undefined);
    }
  };
  useEffect(() => {
    here.current = true;
    void ask("read");
    return () => void (here.current = false);
  }, [app.key, app.version]);
  if (read === "failed")
    return (
      <Facts label="Updates">
        <Fact name="Couldn't read its updates">
          <button type="button" className="outline-btn" onClick={() => void ask("read")}>
            Try again
          </button>
        </Fact>
      </Facts>
    );
  return (
    <Part label="Updates">
      <SkeletonReveal loading={!read} skeleton={<FactsSkeleton n={3} noted />}>
        {/* One made here, or opened from its own address, follows no feed. */}
        {!read?.mode ? (
          <p>No updates</p>
        ) : (
          <dl>
            <Fact name={doing === "check" ? "Checking" : read.error ? "Check failed" : read.status ? "Checked" : read.lastCheck ? "Up to date" : "Not checked yet"} note={read.lastCheck && `Last checked ${ago(read.lastCheck)}`}>
              <button type="button" className="outline-btn" aria-busy={doing === "check"} aria-disabled={!!doing} onClick={() => doing || void ask("check")}>
                Check now
              </button>
            </Fact>
            {read.error && <Fact name="What went wrong" note={read.error} />}
            {((read.status && read.status !== read.error) || read.available) && (
              <Fact name="Update" note={read.status}>
                {read.available && (
                  <button type="button" className="outline-btn" aria-busy={doing === "install"} aria-disabled={!!doing} onClick={() => doing || void ask("install")}>
                    {doing === "install" ? "Updating" : "Update"}
                  </button>
                )}
              </Fact>
            )}
            <Fact name="Install updates">
              <Menu
                label="Install updates"
                align="end"
                trigger={
                  <button type="button" className="outline-btn" aria-label={`Install updates: ${MODES[read.mode]}`}>
                    <span>{MODES[read.mode]}</span>
                    <Icon name="chevron-down" size={14} />
                  </button>
                }
              >
                {(Object.keys(MODES) as (keyof typeof MODES)[]).map((mode) => (
                  <Item key={mode} checked={mode === read.mode} onSelect={() => mode !== read.mode && void ask(mode)}>
                    {MODES[mode]}
                  </Item>
                ))}
              </Menu>
            </Fact>
            {read.channel && (
              <Fact name="Channel">
                <Menu
                  label="Channel"
                  align="end"
                  trigger={
                    <button type="button" className="outline-btn" aria-label={`Channel: ${channelName(read.channel)}`}>
                      <span>{channelName(read.channel)}</span>
                      <Icon name="chevron-down" size={14} />
                    </button>
                  }
                >
                  {read.channels?.map((name) => (
                    <Item key={name} checked={name === read.channel} onSelect={() => name !== read.channel && void ask(`channel=${encodeURIComponent(name)}`)}>
                      {channelName(name)}
                    </Item>
                  ))}
                  <Item checked={read.channel === CUSTOM} onSelect={() => b.askFeed(app, read.channel === CUSTOM ? (read.feed ?? "") : "", async (url) => setRead(await updatesOf(app, `feed=${encodeURIComponent(url)}`)))}>
                    {channelName(CUSTOM)}
                  </Item>
                </Menu>
              </Fact>
            )}
            {read.feed && (
              <Fact name="Feed">
                <Long href={read.feed}>{read.feed}</Long>
              </Fact>
            )}
            {read.updated && <When name="Last updated" note={read.updated.from ? `${read.updated.from} to ${read.updated.to}` : `To ${read.updated.to}`} at={read.updated.at} />}
          </dl>
        )}
      </SkeletonReveal>
    </Part>
  );
}

/** The document an app's publisher keeps at its DID. A plain link. */
function DidDocument({ did }: { did: string }) {
  const url = didDocument(did);
  return (
    url && (
      <Fact name="DID document">
        <a className="outline-btn" href={url} target="_blank" rel="noopener noreferrer">
          {did.startsWith("did:web:") ? "did.json" : "Document"}
          <Icon name={ArrowUpRight01Icon} size={14} />
        </a>
      </Fact>
    )
  );
}

/** All there is to say of a thing, laid out as settings are, with what can be changed changed right there. What isn't known of it is left out. */
function Details({ entry, picked }: { entry: Entry | undefined; picked: boolean }) {
  const b = useBrowse();
  const index = b.index!;
  if (!entry) return null;
  const home = (thing: object) =>
    appsOf(index) && (
      <Fact name="On Home">
        {(entry.kind === "app" ? movesAppsHome(index) : takesOffHome(index)) ? <Switch label="On Home" on={onHome(thing)} onChange={(on) => (on ? b.addToHome(entry) : b.offHome(entry))} /> : onHome(thing) ? "Yes" : "No"}
      </Fact>
    );
  const location = (host: string) => {
    const top: Place = { at: "folder", host, folder: "" };
    return (
      <Fact name="Location">
        <Goes icon={<Icon name={placeIcon(top)} size={16} />} onClick={() => b.go(top)}>
          {hostLabel(index, host)}
        </Goes>
      </Fact>
    );
  };
  /** What its double press does. With nothing picked it is the place that is open already. */
  const main = picked && (
    <Fact name={entry.kind === "trashed" ? "Take out of Trash" : entry.kind === "file" ? `Open in ${entry.file.app.name}` : `Open ${entry.kind}`}>
      <MainButton entry={entry} className="outline-btn" />
    </Fact>
  );
  const type = <Fact name="Type">{typeOf(entry)}</Fact>;
  const app = (of: { did: string; name: string; icon?: string }, note?: string) => {
    const here = appsOf(index)?.find((a) => a.did === of.did);
    return (
      <Fact name="App" note={note}>
        <Goes icon={<AppPicture app={of} size={16} />} onClick={here && (() => b.go({ at: "apps" }, here.key))}>
          {of.name}
        </Goes>
      </Fact>
    );
  };
  if (entry.kind === "trashed") {
    const f = entry.file;
    return (
      <>
        {picked && (
          <Facts label="Actions">
            {main}
            {opensInTrash(entry) && (
              <Fact name="Read it in Agents">
                <button type="button" className="outline-btn" onClick={() => b.open(entry)}>
                  Open
                </button>
              </Fact>
            )}
          </Facts>
        )}
        <Facts label="Details">
          {type}
          {!opensInTrash(entry) && app(f.app)}
          {location(f.host)}
          <When name="Deleted" at={f.deleted} />
          <Fact name="Gone for good">In {leftOf(f)}</Fact>
        </Facts>
      </>
    );
  }
  if (entry.kind === "location") {
    const { host } = entry.folder;
    const you = accountOn(index, host);
    return (
      <>
        {main && <Facts label="Actions">{main}</Facts>}
        <Facts label="Details">
          {type}
          {you && (
            <Fact name="Account">
              <Goes icon={<Avatar name={you.name} image={you.image} size={16} />}>{you.name}</Goes>
            </Fact>
          )}
          <Fact name="Files"><Count host={host} n={index.files.filter((f) => f.host === host).length} /></Fact>
          {index.hosts.some((h) => h.id === host && h.folders) && <Fact name="Folders"><Count host={host} n={index.folders.filter((d) => d.host === host).length} /></Fact>}
        </Facts>
      </>
    );
  }
  if (entry.kind === "folder") {
    const d = entry.folder;
    return (
      <>
        <Facts label="Actions">
          {main}
          <Fact name={keepsLooks(index, d.host) ? "Name, color and icon" : "Name"}>
            <button type="button" className="outline-btn" onClick={() => b.rename(entry)}>
              Edit
            </button>
          </Fact>
          {home(d)}
        </Facts>
        <Facts label="Details">
          {type}
          <Fact name="Items"><Count host={d.host} n={countIn(index, d)} /></Fact>
          {location(d.host)}
          <Fact name="Folder">
            <FolderPick entry={entry} host={d.host} folder={d.parent} />
          </Fact>
        </Facts>
        <Facts label="Access">
          <Fact name="Role">{ROLES.owner}</Fact>
        </Facts>
      </>
    );
  }
  if (entry.kind === "draft")
    return (
      <>
        {main && <Facts label="Actions">{main}</Facts>}
        <Facts label="Details">
          {type}
          <Fact name="In your apps">{entry.draft.added ? "Yes" : "No"}</Fact>
          <When name="Edited" at={entry.draft.edited} />
        </Facts>
      </>
    );
  if (entry.kind === "app") {
    const { did, category, version, servedBy, source, added, away, soon } = entry.app;
    const startPage = startsOn(entry.app);
    return (
      <>
        <Facts label="Actions">
          {main}
          {(!away || entry.app.otherDevice) && !entry.app.tucked && home(entry.app)}
          <DidDocument did={did} />
        </Facts>
        <Facts label="Details">
          <Fact name="Version">{version ?? (soon ? "No build yet" : "Not known")}</Fact>
          {added === undefined ? <Fact name="Added">No</Fact> : <When name="Added" at={added} />}
          {fromOf(entry) && <Fact name="Source"><Source entry={entry} /></Fact>}
          {/* An older shell says neither. */}
          {source !== undefined && <Fact name="Served by">{servedBy ? <Long>{servedBy}</Long> : "This device"}</Fact>}
          {source !== undefined && <Fact name={source.startsWith("did:") ? "Source DID" : "Got from"}><Long>{source}</Long></Fact>}
          <Fact name="App ID"><Long>{did}</Long></Fact>
        </Facts>
        <Facts label="Meta">
          {category !== undefined && <Fact name="Category">{category ?? "None"}</Fact>}
          <Fact name="Start page">{startPage === undefined ? "Not known" : startPage ? "Yes" : "No"}</Fact>
        </Facts>
        <AppFiles key={`files:${entry.id}`} app={entry.app} />
        {canSay("permissions", entry.app) && says("permissions", index) && <Permissions key={`permissions:${entry.id}`} app={entry.app} />}
        {canSay("connections", entry.app) && says("connections", index) && <Connections key={`connections:${entry.id}`} app={entry.app} />}
        {canSay("dependencies", entry.app) && says("dependencies", index) && <Dependencies key={`dependencies:${entry.id}`} app={entry.app} />}
        {!soon && <Tools key={entry.id} app={entry.app}>
          {canSay("updates", entry.app) && says("updates", index) && <Updates key={`updates:${entry.id}`} app={entry.app} />}
        </Tools>}
      </>
    );
  }
  const f = entry.file;
  const changed = changedAt(f);
  const role = roleOf(f);
  const at = placeOf(index, f);
  const serves = appsOf(index)?.find((a) => a.did === f.app.did);
  const shared = sharingOf(f, true).map((c, i) => (i ? c.label.toLowerCase() : c.label));
  return (
    <>
      <Facts label="Actions">
        {main}
        {home(f)}
      </Facts>
      <Facts label="Details">
        {type}
        {app(f.app, f.install && "Not on this device yet. Opening the file gets it.")}
        {location(f.host)}
        {canMove(index, f) ? (
          <Fact name="Folder" note={isDraft(f) && "A draft. Choosing one saves it."}>
            <FolderPick entry={entry} host={f.host} folder={at.folder} unsaved={isDraft(f)} />
          </Fact>
        ) : (
          at.folder && (
            <Fact name="Folder">
              <Goes icon={<TargetIcon folder={index.folders.find((d) => d.host === f.host && d.id === at.folder)} />} onClick={() => b.go(at, entry.id)}>
                {placeName(index, at)}
              </Goes>
            </Fact>
          )
        )}
        {f.size !== undefined && <Fact name="Size">{formatSize(f.size)}</Fact>}
        {f.workspace !== undefined && <Fact name="Holds">{f.workspace} {f.workspace === 1 ? "file" : "files"}</Fact>}
        {changed !== undefined && <When name="Changed" at={changed} />}
        {f.at !== undefined && <When name="Opened" at={f.at} />}
      </Facts>
      <Facts label="Access">
        {role && <Fact name="Role">{ROLES[role]}</Fact>}
        <Fact name="Sharing" note={shared.join(", ") || (f.openWeb ? "Not shared with people or by link" : sharingUnknown(index, f))}>
          {f.host === "cloud" && !f.install && !f.workspace && (
            <button type="button" className="outline-btn" onClick={() => b.share(f)}>
              Share
            </button>
          )}
        </Fact>
        {f.openWeb && (
          <Fact name="Open to the web" note="Anyone can reach it">
            {role === "owner" && (
              <button type="button" className="outline-btn" onClick={() => b.closeWeb(f)}>
                Close
              </button>
            )}
          </Fact>
        )}
        {f.url && (
          <Fact name="Link" note={f.url}>
            <button type="button" className="outline-btn" onClick={() => b.copyLink(f)}>
              Copy
            </button>
          </Fact>
        )}
      </Facts>
      {serves && <Tools key={serves.key} app={serves} />}
    </>
  );
}

// --- The pane

/** The thing an arrow, Home or End goes to from `from`, as its view lays them out: on tiles and in the list, up and down go a row; a gallery's strip is one row. */
function optionFrom(from: HTMLElement, key: string): HTMLElement | undefined {
  const list = from.closest<HTMLElement>("[role=listbox]");
  if (!list) return;
  const all = [...list.querySelectorAll<HTMLElement>("[role=option]")];
  const at = all.indexOf(from);
  if (list.classList.contains("thumbs")) return { ArrowLeft: all[at - 1], ArrowRight: all[at + 1], Home: all[0], End: all.at(-1) }[key];
  if (!list.matches(".tiles, .list")) return { ArrowUp: all[at - 1], ArrowDown: all[at + 1], Home: all[0], End: all.at(-1) }[key];
  // Groups leave rows short, so the row above or below is the one drawn there: its tile over or under this one, else its last.
  const row = (tiles: HTMLElement[], top?: number) => tiles.filter((o) => o.offsetTop === top && o.offsetLeft <= from.offsetLeft).at(-1);
  const above = all.filter((o) => o.offsetTop < from.offsetTop);
  const below = all.filter((o) => o.offsetTop > from.offsetTop);
  return { ArrowLeft: all[at - 1], ArrowRight: all[at + 1], ArrowUp: row(above, above.at(-1)?.offsetTop), ArrowDown: row(below, below[0]?.offsetTop), Home: all[0], End: all.at(-1) }[key];
}

/** A skeleton's line of words, as high as the real one, so what comes stands where it stood. */
export const Words = ({ width, line = 18 }: { width: number | string; line?: number }) => (
  <span className="words" style={{ height: line }}>
    <Skeleton width={width} />
  </span>
);

/** The shape of what is on its way, in each view: as many as were here the last time, under a day or a kind when in that order. */
function PaneSkeleton() {
  const b = useBrowse();
  const { view } = b;
  const here = b.had.here || 8;
  const n = Array.from({ length: view === "table" ? Math.max(1, Math.min(b.page.size, here - b.page.at * b.page.size)) : Math.min(here, 40) }, (_, i) => i);
  const wide = (i: number, least: number, step: number) => least + ((i * 2) % 5) * step;
  const grouped = (things: ReactNode) =>
    !b.query && (b.order.by === "kind" || b.order.by === "date") ? (
      <div className="group">
        <p>
          <Words width={72} line={view === "list" ? 22 : 16} />
        </p>
        {things}
      </div>
    ) : (
      things
    );
  if (view === "icons")
    return (
      <div className="tiles">
        {grouped(
          n.map((i) => (
            <div key={i} className="tile">
              <Skeleton width={48} height={48} radius={12} />
              <Words width={wide(i, 44, 8)} />
            </div>
          )),
        )}
      </div>
    );
  if (view === "gallery")
    return (
      <div className="gallery">
        <div className="gallery-stage">
          <Skeleton width={144} height={144} radius={36} />
          <Words width={112} line={20} />
          <Words width={176} />
          <span className="button-wait">
            <Skeleton width={60} height={36} radius={18} />
          </span>
        </div>
        <div className="gallery-strip">
          <ScrollFade x>
            <div className="thumbs">
              {n.map((i) => (
                <div key={i} className="thumb">
                  <Skeleton width={40} height={40} radius={10} />
                  <Words width={wide(i, 32, 7)} line={16} />
                </div>
              ))}
            </div>
          </ScrollFade>
        </div>
      </div>
    );
  if (view === "columns")
    return (
      <div className="columns-wait">
        {/* A folder's own is beside the one it is in. */}
        {(b.place.at === "folder" && b.place.folder && !b.query ? [0, 1] : [0]).map((column) => (
          <div key={column} className="column">
            {grouped(
              n.map((i) => (
                <div key={i} className="column-row">
                  <Skeleton width={20} height={20} radius={5} />
                  <Words width={wide(i + column, 64, 16)} />
                </div>
              )),
            )}
          </div>
        ))}
      </div>
    );
  if (view === "list")
    return (
      <div className="list">
        {grouped(
          n.map((i) => (
            <div key={i} className="item">
              <Skeleton width={36} height={36} radius={10} />
              <span className="row-words">
                <Words width={wide(i, 64, 14)} line={20} />
                <Words width={wide(i + 1, 120, 20)} />
              </span>
              <span className="more-wait">
                <Skeleton width={14} height={4} />
              </span>
            </div>
          )),
        )}
      </div>
    );
  return <RowsSkeleton n={n} wide={wide} grouped={grouped} />;
}

/** The columns with only a word or a number in them. */
const NARROW: Column["id"][] = ["size", "limit", "version", "channel"];
const GROUPED: Column["id"][] = ["people", "tools", "events", "permissions", "connections", "dependencies"];
function RowsSkeleton({ n, wide, grouped }: { n: number[]; wide: (i: number, least: number, step: number) => number; grouped: (things: ReactNode) => ReactNode }) {
  const b = useBrowse();
  const table = useRef<HTMLDivElement>(null);
  const { shown, line, style } = useColumns(b, table);
  const more = (
    <span className="more-wait">
      <Skeleton width={14} height={4} />
    </span>
  );
  const box = <Skeleton width={16} height={16} radius={5} />;
  return (
    <div className="rows" ref={table} data-line={line} style={style}>
      <div className="rows-head">
        <span className="row-start">
          {box}
          <Words width={32} line={16} />
        </span>
        {shown.map(({ id, label }) => (
          <Words key={id} width={label.length * 6} line={16} />
        ))}
        <span className="more-wait">
          <Skeleton width={16} height={16} radius={5} />
        </span>
      </div>
      <div className="rows-body">
        {grouped(
          n.map((i) => (
            <div key={i} className="row">
              <span className="row-start">
              {box}
              <span className="row-name">
                <Skeleton width={20} height={20} radius={5} />
                <span className="row-words">
                  <Words width={wide(i, 72, 18)} />
                  <span className="row-meta">
                    <Words width={wide(i + 1, 120, 20)} line={16} />
                  </span>
                </span>
              </span>
              </span>
              {shown.map(({ id }, at) => (
                <span key={id} className="row-cell">
                  {/* Few files are shared, so few rows have anything there. */}
                  {id === "from" ? <Skeleton width={i % 3 ? 56 : 44} height={20} radius={6} /> : GROUPED.includes(id) ? (id === "people" ? i % 4 === 1 : id !== "tools" || inApps(b) || i % 3 === 0) && <GroupWait /> : id === "link" ? i % 4 === 1 && <Words width={62} /> : id === "start" ? (inApps(b) || i % 3 === 0) && <Words width={20} /> : <Words width={NARROW.includes(id) ? 40 : wide(i + at, 60, 10)} />}
                </span>
              ))}
              {more}
            </div>
          )),
        )}
      </div>
    </div>
  );
}

/** A place with nothing in it: one line on what goes there, beside what adds it. */
function Nothing() {
  const b = useBrowse();
  const place = b.place;
  const index = b.index!;
  const missing = unlisted(index, place, b.query) ?? (place.at === "trash" && !b.query ? (b.trashFailed ? `Couldn't list the files on ${hostLabel(index, "cloud")}.` : trashUnread(b.trash)) : undefined);
  if (b.total)
    return (
      <>
        <p>Nothing here matches the filter. {missing}</p>
        <button type="button" className="outline-btn" onClick={() => b.setFilter(NO_FILTER)}>
          Clear filter
        </button>
      </>
    );
  // A host out of reach isn't empty.
  if (missing)
    return (
      <>
        <p>
          {b.query && `Nothing found so far for “${b.query}”. `}
          {missing}
        </p>
        <button type="button" className="outline-btn" onClick={b.load}>
          Try again
        </button>
      </>
    );
  if (b.query) return <p>Nothing matches “{b.query.trim()}”. Search looks at names, not at what is in files.</p>;
  if (place.at === "apps")
    return (
      <>
        <p>Apps you add to Alto show up here.</p>
        {b.openStore && (
          <button type="button" className="outline-btn" onClick={b.openStore}>
            Open {STORE_NAME}
          </button>
        )}
      </>
    );
  if (place.at === "drafts")
    return (
      <>
        <p>Apps you're making show up here.</p>
        {makesApps(b.index!) && (
          <button type="button" className="outline-btn" onClick={b.newApp}>
            New app
          </button>
        )}
      </>
    );
  if (place.at === "home") return <p>Nothing is on Home. Add to Home, in the menu of a file, a folder or an app, puts it here.</p>;
  if (place.at === "recents") return <p>Files you open show up here.</p>;
  if (place.at === "shared") return <p>Files shared with you, and the ones you share, show up here.</p>;
  if (place.at === "trash") return <p>Trash is empty.</p>;
  return (
    <>
      <p>{place.at === "library" || place.at === "files" ? "No files yet." : place.folder ? "This folder is empty." : `No files on ${placeName(b.index, place)} yet.`}</p>
      {b.newFile && (
        <button type="button" className="outline-btn" onClick={b.newFile}>
          New file
        </button>
      )}
    </>
  );
}

export function Pane() {
  const b = useBrowse();
  // With nothing to show yet but the locations, a host not heard from isn't empty.
  const waiting = !b.index || (!b.entries.some((e) => e.kind !== "location") && b.short === "waiting");
  useDoublePress();
  /** A right press selects the thing it was on, as a press does, or none: the menu is about what is selected. */
  const pick = (target: EventTarget | null | undefined) => {
    if (!(target instanceof Element)) return;
    const on = target.closest<HTMLElement>("[data-id]");
    // On one of several, the menu is for them all.
    if (on?.dataset.id && b.marked.includes(on.dataset.id)) return;
    // Its focus selects it, and in the columns goes to its column's folder.
    flushSync(() => {
      // The gallery's large one takes no focus.
      if (on?.role !== "option") b.select(on?.dataset.id ?? "");
      else on.focus({ preventScroll: true });
    });
  };
  function onKeyDown(e: KeyboardEvent<HTMLElement>) {
    const from = e.target as HTMLElement;
    if (from.getAttribute("role") !== "option") return;
    const mod = e.metaKey || e.ctrlKey;
    const entry = b.picked;
    const done = () => (e.preventDefault(), e.stopPropagation());
    if (e.key === "Enter" || (mod && e.key === "ArrowDown")) return entry && (done(), b.open(entry), "folder" in entry && b.focusSoon());
    if (e.key === "F2") return entry && b.canRename(entry) && (done(), b.rename(entry));
    if (e.key === "Delete" || (mod && e.key === "Backspace")) return entry && (done(), b.remove(entry));
    if (mod || e.altKey) return;
    const to = optionFrom(from, e.key);
    if (to) return done(), to.focus(), b.select(to.dataset.id!);
    if (b.view !== "columns") return;
    // In the columns, right goes into the selected folder and left goes back out of this one.
    if (e.key === "ArrowRight" && entry && "folder" in entry) done(), b.open(entry), b.focusSoon();
    else if (e.key === "ArrowLeft" && !b.query && b.place.at === "folder" && b.place.folder) done(), b.up(), b.focusSoon();
  }
  const here = b.place.at === "folder" && !b.query ? b.place : undefined;
  /** The list the band is in: in the columns it picks from one. */
  const ground = useRef<Element | null>(null);
  const band = useMarquee(
    b.marked,
    (ids) => {
      const column = ground.current instanceof HTMLElement ? ground.current.dataset.folder : undefined;
      // In another column than this folder's, it goes to that one, as a press on a thing there does.
      if (ids.length && here && column !== undefined && column !== here.folder) b.go({ ...here, folder: column });
      b.mark(ids);
    },
    () => ground.current?.querySelectorAll<HTMLElement>("[role=option]") ?? [],
  );
  /** A mouse drag from between the things, or from anywhere in a row but its picture and words, draws a band. */
  function onPointerDown(e: PointerEvent<HTMLElement>) {
    const at = e.target as Element;
    const on = at.closest("[data-id]");
    if (b.view === "gallery" || at.closest("button, a") || (on && (!on.matches(".row, .item") || at.closest(".glyph, .row-words")))) return;
    // The scrollbar's own drag scrolls.
    const box = at.getBoundingClientRect();
    if (!on && (e.clientX - box.left > at.clientLeft + at.clientWidth || e.clientY - box.top > at.clientTop + at.clientHeight)) return;
    const column = at.closest<HTMLElement>(".column");
    // Beside a list of its own, a folder's column is a look inside it.
    if (b.view === "columns" && (!column || (!here && column.dataset.folder !== undefined))) return;
    ground.current = column ?? e.currentTarget;
    band.onPointerDown(e);
  }
  return (
    <div className="pane-frame">
      {band.rect && createPortal(<div className="marquee" style={band.rect} aria-hidden />, document.body)}
      {b.failed ? (
        <div className="alone" role="alert">
          <p>{b.failed}</p>
          <button type="button" className="outline-btn" onClick={b.load}>
            Try again
          </button>
        </div>
      ) : (
        <SkeletonReveal loading={waiting} skeleton={<PaneSkeleton />}>
          {b.index && (
            <MenuRoot onOpenChange={(open, { event }) => void (open && pick(event?.target))}>
              <MenuContextTrigger
                className="pane"
                data-over={b.over === "pane" || undefined}
                onContextMenuCapture={(e) => pick(e.target)}
                onKeyDown={onKeyDown}
                onPointerDown={onPointerDown}
                // A press between the things selects none.
                onClick={(e: MouseEvent) => void ((e.target as Element).closest("[data-id], button, a") || b.select(""))}
                {...(here && b.view !== "columns" ? b.dropOn("pane", here.host, here.folder) : {})}
              >
                {b.entries.length > 0 && b.place.at === "trash" && !b.query && trashUnread(b.trash) && (
                  <p className="pane-note" role="status">
                    {trashUnread(b.trash)}{" "}
                    <button type="button" className="outline-btn" onClick={b.load}>
                      Try again
                    </button>
                  </p>
                )}
                {!b.entries.length && (b.total > 0 || !(here && b.view === "columns")) ? (
                  <div className="alone">
                    <Nothing />
                  </div>
                ) : b.view === "icons" ? (
                  <Tiles />
                ) : b.view === "list" ? (
                  <List />
                ) : b.view === "table" ? (
                  <Rows />
                ) : b.view === "gallery" ? (
                  <Gallery />
                ) : (
                  <Columns />
                )}
              </MenuContextTrigger>
              <MenuContent className="menu" aria-label={b.several.length ? items(b.several.length) : (b.picked?.name ?? placeName(b.index, b.place))} style={{ width: 220 }}>
                <MenuItems />
              </MenuContent>
            </MenuRoot>
          )}
        </SkeletonReveal>
      )}
    </div>
  );
}

/** What a drag carries: files and folders, each by what its host calls it. */
export const DRAG = "application/x-alto-file";
export type Dragged = { kind: "file" | "folder"; key: string; host: string };
export const dragged = (e: DragEvent): Dragged[] | undefined => {
  const raw = e.dataTransfer.getData(DRAG);
  return raw ? (JSON.parse(raw) as Dragged[]) : undefined;
};
