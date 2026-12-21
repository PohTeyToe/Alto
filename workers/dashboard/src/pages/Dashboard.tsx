import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNewApp } from "../components/NewApp";
import { Invited } from "../components/Invited";
import { useNavigate, useSearchParams } from "react-router";
import {
  AppGrid,
  AppList,
  AppsSkeleton,
  ConfirmDialog,
  Trash,
  useLongPress,
  type AppsItem,
} from "../components/HomeSheets";
import { ViewRows } from "../components/HeaderMenus";
import { Menu, MenuChoices, MenuItem, MenuLabel, MenuSeparator } from "../components/Menu";
import { FileWidgets, type FileWidget, type WidgetState } from "../components/FileWidgets";
import { SkeletonReveal } from "../components/SkeletonReveal";
import { useHomeDrag, type HomeLayout } from "../components/useHomeDrag";
import { usePullToRefresh } from "../components/usePullToRefresh";
import { SelectBar } from "../components/SelectBar";
import { choosesAll, useMarquee } from "../components/useMarquee";
import { IconButton } from "../components/Button";
import { Icon } from "../components/Icon";
import { openApp } from "../lib/files";
import { closeTab, getTabInfo, getTabs, openTab, setStartPath, useTabInfoVersion, useTabs } from "../lib/tabs";
import { PIN, STARTER, WELCOME_FILE, addHomePin, downloadApp, getApp, getHomeLayout, getHomePins, listApps, onAppsChanged, removeHomePins, setHomeHidden, setHomeLayout, setHomePinView, welcomeHome, type AppSummary, type HomePin, type SavedHome } from "../lib/apps";
import { forkRefusal } from "../lib/fork";
import { useForkFlow } from "../components/ForkFlow";
import { catalogEntry, loadCatalog, openStoreApp, storeApp, useStoreAccess, type CatalogApp } from "../lib/catalog";
import { BROWSE_ENTRY, CANVAS_ENTRY, STARTERS } from "../lib/public-apps";
import { storeFilesApp, useOpenApp } from "../lib/use-open-app";
import { BROWSE_APP_DID, isFilesApp } from "../lib/files-app";
import { CloudError, useAccount, type CloudTrashed } from "../lib/cloud";
import { signIn } from "../lib/sign-in";
import { Toasts, type Toast } from "alto-ui/kit/toasts";
import { onHostsChanged } from "../lib/live-workers/saved-hosts";
import type { LiveWorkerEntry, HostFile } from "../lib/live-workers/hosts";
import type { TrashEntry } from "../lib/backend";
import {
  fileLocation,
  homeFiles,
  hostLabel,
  installRef,
  listAllLiveWorkers,
  loadAllFiles,
  newFile,
  findOpen,
  openHomeFile,
  trashFiles,
  type HomeFile,
  type HostFolder,
  type HostName,
} from "../lib/files";
import { findOrCreateLiveFile, hiddenLiveWorkers, listLiveFiles, onLiveFilesChanged, removeAppsConfirm, type LiveFile } from "../lib/live-files";
import { removeApps, takeRemoveFailure, useRemovals } from "../lib/remove-app";
import { setHomeView, useHomeView } from "../lib/home-view";
import { BUILTIN_APPS, STORE_ID } from "../lib/tab-ids";
import { hover, press, unhover, unpress } from "../lib/opening";
import { releaseLabel } from "../lib/swbn/release";
import { toggleChat } from "../components/Sidebar";
import { Tips, type TipShows } from "../components/Tips";

/** A menu at a point: Add's, from the ground; an app's, from its icon. */
/** The menu a right-click or a long press opens: Add's on the ground, or an icon's, by its key. */
type HomeMenu = { kind: "add"; x: number; y: number } | { kind: "icon"; key: string; x: number; y: number };

type Sheet =
  | { kind: "info"; appId: string }
  | { kind: "trash" }
  | { kind: "confirm"; title: string; text: string; action: string; run: () => Promise<void> };

const sheetKeys = new WeakMap<object, number>();
let sheetCount = 0;
const sheetKey = (s: object) => sheetKeys.get(s) ?? (sheetKeys.set(s, ++sheetCount), sheetCount);

const AppInfo = lazy(() => import("../components/AppInfo").then((m) => ({ default: m.AppInfo })));

/** The most the dock holds before Trash: its own icons and three more. On a phone its icons shrink to fit. */
const DOCK_MAX = 7;
/**
 * What the dock starts with, in this order: the App Store, and two of the store's apps, Browse and Alto examples.
 * Browse is for everyone, signed in or not (lib/public-apps.ts BROWSE_ENTRY); the other two are the store's members'.
 * Trash is after them, always: at the dock's end, past a line, and no drag moves it (it is not in the layout): the
 * dock is the one place it is, never among the library's icons. Agents starts among Home's. Developer and Settings
 * have no icon on Home, in any view: Developer is Create's and Quick Open's, Settings is in the account's menu.
 */
const DOCKED = [STORE_ID, "browse", "examples"];
/**
 * What Home leaves to the library (the View menu's Library), whoever is signed in and wherever it runs: the Files
 * app. A place an older layout saved for it is not used.
 */
const TUCKED = new Set(["files"]);
/**
 * Every icon of the shell's own, by its key: each keeps its saved place while it is hidden for now (Agents signed out,
 * the store's Files while the catalog loads, the App Store offline), so a drag meanwhile doesn't drop it (saveLayout).
 * DOCKED only says where some of them start.
 */
const SHELL_KEYS = new Set([STORE_ID, "files", "agents", "browse", "examples"]);
/** The store's apps among them, by their DIDs: each is its copy here, or, for the store's members, the store's until the first click adds it. */
const DOCKED_APPS: Record<string, string> = { browse: BROWSE_APP_DID, examples: "did:web:appos.assistant-ui.workers.dev:mint:assistant-ui:examples" };
/**
 * What a signed-out Home starts with, on the desktop (lib/public-apps.ts STARTERS: Stickies and Canvas): their folders
 * here are public, so they are for everyone, not only the App Store's members, and each entry is the catalog's. One is
 * there until the person has the app, which the first click adds. Removed, it is off Home, and the library has it.
 */
const starters = () => STARTERS.flatMap((raw) => catalogEntry(raw) ?? []);

/**
 * Where Home's icons (`keys`) go: as last saved, each in the grid or the dock. One never placed goes to the end of the
 * grid, or to the dock if it is one of those the dock starts with (`docked`) and the dock has room. The saved layout also places the
 * icons hidden for now (the App Store offline, Agents signed out): each comes back where it was (withHidden).
 */
function placed(keys: string[], saved: SavedHome, docked: string[]): HomeLayout {
  const here = new Set(keys);
  const known = new Set([...saved.order, ...(saved.dock ?? [])]);
  const dock = (saved.dock ?? []).filter((k) => here.has(k)).slice(0, DOCK_MAX);
  for (const k of docked) if (here.has(k) && !known.has(k) && dock.length < DOCK_MAX) dock.push(k);
  const rest = keys.filter((k) => !dock.includes(k));
  const rank = new Map(saved.order.map((k, i) => [k, i]));
  // A stable sort: icons never placed keep the order they came in, after the placed ones.
  return { grid: rest.sort((a, b) => (rank.get(a) ?? Infinity) - (rank.get(b) ?? Infinity)), dock };
}

/**
 * The layout a drag saves: `next`, the icons on screen, with each saved one not on screen now (hidden for now) back in
 * its list after the saved icon before it, so only the dragged icon moves. One `keep` says is gone isn't kept. The
 * dock holds DOCK_MAX at most, as placed() shows it: a hidden dock icon past that goes to the grid's start.
 */
function withHidden(next: HomeLayout, saved: SavedHome, keep: (key: string) => boolean): { order: string[]; dock: string[] } {
  const shown = new Set([...next.grid, ...next.dock]);
  const over: string[] = [];
  const merge = (now: string[], before: string[], max = Infinity) => {
    const out = [...now];
    before.forEach((k, i) => {
      if (shown.has(k) || out.includes(k) || !keep(k)) return;
      if (out.length >= max) return void over.push(k);
      const prev = before.slice(0, i).reverse().find((p) => out.includes(p));
      out.splice(prev === undefined ? 0 : out.indexOf(prev) + 1, 0, k);
    });
    return out;
  };
  const dock = merge(next.dock, saved.dock ?? [], DOCK_MAX);
  return { order: [...over, ...merge(next.grid, saved.order.filter((k) => !over.includes(k)))], dock };
}

/**
 * Home: the person's apps, an icon and a name each, and a dock at the bottom. On a desktop the icons are a grid in
 * rows from the top left, over a dock at the bottom edge whose icons grow under the pointer, with a dot under
 * each one that is open. On a phone it is a phone's home screen: the icons four to a row, over the dock. The dock starts with DOCKED: the App Store for its members (src/store), and the store's
 * Browse and Alto examples; and it ends with Trash, past a line, which no drag moves (it is not in the layout).
 * Agents (agent sessions, signed in) starts among Home's; the Files app is the library's (TUCKED); Developer and
 * Settings have no icon here. A drag moves any other icon among the others, into the dock or
 * out of it, and the layout is kept (lib/apps.ts setHomeLayout). A right-click or a long press on the ground opens
 * Add's menu; on an icon, the icon's, or with several picked and it one of them, theirs.
 */
export function Dashboard() {
  const [apps, setApps] = useState<Map<string, AppSummary> | null>(null);
  /** Home's layout as last saved, and, while an icon is dragged, as the drag has it. */
  const [saved, setSaved] = useState<SavedHome>({ order: [] });
  const view = useHomeView();
  const [dragged, setDragged] = useState<HomeLayout | null>(null);
  /** The store's catalog, for the dock's Files while none is here, and for the View menu's Store. */
  const [catalog, setCatalog] = useState<CatalogApp[]>();
  const [liveFiles, setLiveFiles] = useState<LiveFile[]>([]);
  const [liveWorkers, setLiveWorkers] = useState<Map<string, LiveWorkerEntry[]>>(new Map());
  const [trash, setTrash] = useState<Map<string, TrashEntry[]>>(new Map());
  const [trashElsewhere, setTrashElsewhere] = useState<CloudTrashed[]>([]);
  const [others, setOthers] = useState<HostFile[]>([]);
  const [named, setNamed] = useState<Map<string, HostName>>(new Map());
  /** The files and folders on Home (lib/apps.ts HomePin), and the hosts' folders, for a folder's name and what it holds. */
  const [pins, setPins] = useState<HomePin[]>([]);
  const [folders, setFolders] = useState<HostFolder[]>([]);
  /** What each file shown as a widget has to say under its frame (components/FileWidgets.tsx): shown, or can't be. */
  const [widgetStates, setWidgetStates] = useState<Record<string, WidgetState | undefined>>({});
  const onWidgetState = useCallback((key: string, state: WidgetState | undefined) => setWidgetStates((was) => (was[key] === state ? was : { ...was, [key]: state })), []);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  /** Apps being removed (lib/remove-app.ts): gone from Home at the tap, back with the error if their removal fails. */
  const { removing, failure: removeFailure } = useRemovals();
  const [relist, setRelist] = useState(0);
  /** A pull down from the top, on a phone, is loading Home again: its skeleton stands for it meanwhile. */
  const [reloading, setReloading] = useState(false);
  /** Reads this device's apps and files again (the effect below has it). */
  const readHome = useRef<() => Promise<void>>(async () => {});
  /**
   * What went wrong, as the kit's card toast (alto-ui/kit/toasts): what happened over what it is about, and the way
   * on, under the header. It has no picture: none says anything here. It goes by itself after a while, with a swipe
   * up, or with its Dismiss.
   */
  const [error, setAlert] = useState<Toast | null>(null);
  const setError = (alert: { title: string; detail?: string; action?: Toast["action"] } | null) =>
    setAlert(alert && { id: Date.now(), text: alert.title, problem: true, detail: alert.detail ?? "", ...(alert.action && { action: alert.action }) });
  // It goes by itself after a while.
  useEffect(() => {
    if (!error) return;
    const gone = setTimeout(() => setAlert(null), 6000);
    return () => clearTimeout(gone);
  }, [error]);
  const [menu, setMenu] = useState<HomeMenu | null>(null);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const add = useNewApp();
  const navigate = useNavigate();
  const closeMenu = useCallback(() => setMenu(null), []);
  /** The icons that are picked, by their keys: what a drag over the ground touched, or a press with Shift or ⌘ took in. */
  const [picked, setPicked] = useState<string[]>([]);
  const marquee = useMarquee(picked, setPicked);
  /** While icons are in hand, and until they have settled where they were let go. */
  const [dragging, setDragging] = useState(false);
  /** Every app on Home now, in its order: what ⌘A picks. */
  const pickable = useRef<string[]>([]);
  // Escape lets go of the picked ones, and ⌘A picks every app: on Home itself, never in a field, a dialog or a menu.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector("dialog[open], [role=menu]") || (e.target as Element | null)?.closest?.("input, textarea, select, [contenteditable]")) return;
      if (e.key === "Escape") setPicked((was) => (was.length ? [] : was));
      else if (choosesAll(e) && pickable.current.length) {
        e.preventDefault();
        setPicked(pickable.current);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  // The App Store: only for its members (workers/dashboard/store.ts).
  const store = useStoreAccess();
  // The store was Home's Store tab (/?tab=store) from Dec 14 to Dec 16, 2026: a link to it opens the store. This can go Jan 16, 2027.
  const [params] = useSearchParams();
  const wantsStore = store && params.get("tab") === "store";
  useEffect(() => {
    if (wantsStore) navigate(`/apps/${STORE_ID}`, { replace: true });
  }, [wantsStore]);
  const account = useAccount().status;
  // A signed-out Home starts with Welcome, a Canvas board that says what Alto is: once (lib/apps.ts welcomeHome).
  useEffect(() => {
    if (account === "signed-out" || account === "unavailable") void welcomeHome(CANVAS_ENTRY.id).catch(() => {});
  }, [account]);
  const homeRef = useRef<HTMLDivElement>(null);
  // The apps with a tab open, by their keys: each has a dot under it in the dock.
  const tabs = useTabs();
  useTabInfoVersion();
  const running = new Set(tabs.map((id) => getTabInfo(id)?.appKey));

  // This device's apps and files.
  useEffect(() => {
    let stale = false;
    const refresh = () =>
      Promise.all([listApps(), listLiveFiles(), hiddenLiveWorkers(), getHomeLayout(), getHomePins()]).then(
        ([list, all, hide, home, pinned]) => {
          if (stale) return;
          setSaved(home);
          setPins(pinned);
          setApps(new Map(list.map((a) => [a.id, a])));
          setLiveFiles(all);
          setHidden(hide);
        },
        (e: Error) => setError({ title: e.message }),
      );
    readHome.current = refresh;
    void refresh();
    const offApps = onAppsChanged(() => void refresh());
    const offLiveFiles = onLiveFilesChanged(() => void refresh());
    return () => {
      stale = true;
      offApps();
      offLiveFiles();
    };
  }, []);

  const needsLiveWorkersNow = sheet?.kind === "info" || sheet?.kind === "trash";
  const [idleReady, setIdleReady] = useState(needsLiveWorkersNow);
  useEffect(() => {
    if (idleReady) return;
    if (needsLiveWorkersNow) {
      setIdleReady(true);
      return;
    }
    if (!apps) return;
    const ric = (
      window as Window & {
        requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
        cancelIdleCallback?: (id: number) => void;
      }
    ).requestIdleCallback;
    let idleId: number | undefined;
    const timer = window.setTimeout(() => {
      if (ric) idleId = ric(() => setIdleReady(true), { timeout: 1000 });
      else setIdleReady(true);
    }, 250);
    return () => {
      window.clearTimeout(timer);
      if (idleId !== undefined) {
        (window as Window & { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback?.(idleId);
      }
    };
  }, [idleReady, needsLiveWorkersNow, apps]);

  const liveWorkersActive = idleReady || needsLiveWorkersNow;

  // Every host's LiveWorkers: after the local Apps grid paints (or immediately when Trash or App info shows),
  // and again when apps, hosts or the sign-in change.
  useEffect(() => {
    if (!liveWorkersActive) return;
    let run = 0;
    const refresh = () => {
      const mine = ++run;
      void listAllLiveWorkers().then((m) => {
        if (mine !== run) return;
        setLiveWorkers(m.actors);
        setTrash(m.trash);
        setTrashElsewhere(m.trashElsewhere);
        setOthers(m.others);
        setNamed(m.named);
        setFolders(m.folders);
      }, () => {});
    };
    refresh();
    const offApps = onAppsChanged(refresh);
    const offHosts = onHostsChanged(refresh);
    return () => {
      run++;
      offApps();
      offHosts();
    };
  }, [account, relist, liveWorkersActive]);

  const trashed = useMemo(() => trashFiles([...(apps?.values() ?? [])], trash, trashElsewhere), [apps, trash, trashElsewhere]);
  const files = useMemo(
    () => homeFiles([...(apps?.values() ?? [])], liveFiles, liveWorkers, new Set([...hidden, ...trashed.map((t) => t.key)]), others, named),
    [apps, liveFiles, liveWorkers, hidden, trashed, others, named],
  );

  // What needs the person's account says so, with the way to it; anything else says what happened.
  const fail = (e: unknown) =>
    setError(
      e instanceof CloudError && e.code === "signed-out"
        ? { title: "Sign in to use this", detail: "It needs your Alto account", action: { label: "Sign in", run: () => void signIn() } }
        : { title: e instanceof Error ? e.message : String(e) },
    );
  // A removal that failed, here or while Home was away: its app is back, and this says why.
  useEffect(() => {
    if (removeFailure === undefined) return;
    fail(removeFailure);
    takeRemoveFailure();
  }, [removeFailure]);
  const { go, goFromHere, launch, openFromStore, storeList } = useOpenApp(fail);

  async function makeNew(appId: string) {
    // Made either way; opened only when the person is still where they asked.
    const open = goFromHere();
    const app = await getApp(appId);
    if (app) open(await newFile(app));
  }

  /** Remove for one app or the picked ones: one question for them all, counted now. `also`: what goes with them once it is answered. */
  async function confirmRemoveApps(list: AppSummary[], also?: () => Promise<void>) {
    const { local, ...ask } = await removeAppsConfirm(list);
    setSheet({
      kind: "confirm",
      ...ask,
      run: async () => {
        setPicked((was) => was.filter((id) => !list.some((a) => a.id === id)));
        void removeApps(list.map((a, i) => ({ id: a.id, local: local[i] })));
        await also?.();
      },
    });
  }

  /** The icons that stand for a store app that isn't here yet (one Home starts with, one the dock starts with, the store's Files), by their keys: the first open adds it. */
  const notHere = new Map<string, CatalogApp>();
  /**
   * Open for the picked icons: a tab each, one that isn't here yet added first, and the last one shown. One of the
   * shell's own pages (the App Store, Agents) is no tab: it opens when no app among them does.
   */
  async function openPicked(ids: string[]) {
    const open = goFromHere();
    let last: string | undefined;
    for (const id of ids) {
      const entry = notHere.get(id);
      if (entry) openTab((last = await openStoreApp(entry)));
      else if (appOf(id)) openTab((last = await openApp(appOf(id)!.id)));
      else if (pinOf(id)) openTab((last = await pinTab(pinOf(id)!)));
    }
    if (last) open(last);
    else icons.get(ids[0]!)?.open();
  }
  /**
   * The app an icon stands for, on this device: one that isn't here yet (notHere) is added first, as its first open
   * adds it, and nothing opens. For what its menu does with the app itself: its info, a download, a fork.
   */
  async function appHere(key: string): Promise<AppSummary> {
    const here = appOf(key);
    if (here) return here;
    const entry = notHere.get(key);
    if (!entry) throw new Error("That app isn't here.");
    return storeApp(entry);
  }
  /** Takes icons off Home, by their keys, or puts them back on it: the library (the View menu's Library) has them meanwhile. */
  function setOff(ids: string[], hidden: boolean) {
    setSaved((was) => ({ ...was, hidden: [...(was.hidden ?? []).filter((k) => !ids.includes(k)), ...(hidden ? ids : [])] }));
    void setHomeHidden(ids, hidden).catch(fail);
  }
  /**
   * Remove for the picked icons: the apps after one question, and with them the ones Home starts with, which keep
   * nothing, so they are only taken off Home: alone, they go at once, as their menu's Remove has it.
   */
  async function removePicked(ids: string[]) {
    const dropStarters = async () => {
      const gone = ids.filter((id) => id.startsWith(STARTER));
      setOff(gone, true);
      setPicked((was) => was.filter((id) => !gone.includes(id)));
    };
    const list = ids.flatMap((id) => appOf(id) ?? []);
    await (list.length ? confirmRemoveApps(list, dropStarters) : dropStarters());
  }

  // Fork: its confirm, the app, then its owner is asked about the original's files they own (components/ForkFlow.tsx).
  const fork = useForkFlow({ onFilesForked: () => setRelist((n) => n + 1), onError: fail });

  const appItem = (a: AppSummary): AppsItem => ({
    key: a.id,
    appId: a.id,
    name: a.name,
    icon: a.icon,
    appKey: a.key,
    update: a.updates?.available && releaseLabel(a.updates.available),
    open: () => void launch(a.id),
    press: () => press(a.id, () => findOpen(a.id)),
    unpress: () => unpress(a.id),
    hover: () => hover(a.id, () => findOpen(a.id)),
    unhover: () => unhover(a.id),
    description: a.description,
  });

  // The apps Home shows: every one here but those being removed (useRemovals), which go at once. Every icon built from
  // the apps starts from these.
  const homeApps = [...(apps?.values() ?? [])].filter((a) => !removing.has(a.id));
  // The Files app is one of the shell's own icons, not one of the apps: the one here, or for the App Store's members
  // the store's, which the first click adds.
  const filesApp = homeApps.find((a) => isFilesApp(a.bundleId));
  // The store's catalog, for the icons Home has of the store's while there is no copy here (Files, and the dock's Browse
  // and Alto examples), and for the View menu's Store.
  // The set Home shows (the View menu's Library and Store), which takes it over while there is one: the store's only
  // for its members (useHomeView drops it for anyone else).
  const sets = view.sets;
  const showAs = sets.length ? "sets" : view.show;
  const showLibrary = sets.includes("library");
  const showStore = sets.includes("store");
  useEffect(() => {
    if (!store) return;
    let stale = false;
    // One that can't be read is a store with nothing in it: the View menu's Store stops waiting for it.
    void loadCatalog().then((list) => !stale && setCatalog(list), () => !stale && setCatalog((was) => was ?? []));
    return () => {
      stale = true;
    };
  }, [store]);
  const storeFiles = storeFilesApp(catalog ?? []);

  // Every icon on Home by its key: an app's id, or one of the shell's own (SHELL_KEYS).
  const shown = homeApps.filter((a) => a !== filesApp);
  const icons = new Map<string, AppsItem>(shown.map((a) => [a.id, appItem(a)]));
  /** The app an icon is, by its key: never the key itself, which for the Files app is "files". */
  const appOf = (key: string) => {
    const id = icons.get(key)?.appId;
    return id ? apps?.get(id) : undefined;
  };
  // Signed out (or where there is no sign-in), Home starts with the apps everyone gets: each until the person has it.
  // One they removed is off Home (`off`, below).
  const first = apps && (account === "signed-out" || account === "unavailable") ? starters().filter((e) => !shown.some((a) => a.bundleId === e.id)) : [];
  for (const e of first) {
    notHere.set(STARTER + e.id, e);
    icons.set(STARTER + e.id, { key: STARTER + e.id, name: e.name, icon: e.icon, appKey: e.id, description: e.description, open: () => openFromStore(e) });
  }
  // Files and folders on Home (Browse's Add to Home; lib/apps.ts HomePin), each an icon as an app's: a file's is its
  // app's under the file's name, a folder's is a folder. Shown as a widget (its menu's View as), one says more: where a
  // file is and when it was opened, or what a folder holds (HomeSheets.tsx AppGrid).
  const pinOf = (key: string) => (key.startsWith(PIN) ? pins.find((p) => p.key === key) : undefined);
  const isPinned = (pin: HomePin) => (f: HomeFile) => f.key === pin.id || f.liveFile?.id === pin.id;
  /**
   * The tab a file or a folder on Home opens. A file's is its own, in its app; Welcome isn't made until its first open,
   * which adds Canvas as Canvas's own first open does, and Canvas draws the board (apps/canvas/src/welcome.ts). A
   * folder's is Browse's, which starts in the folder its address names (apps/browse/src/main.tsx startPlace): one
   * open already starts over there.
   */
  async function pinTab(pin: HomePin): Promise<string> {
    if (pin.kind === "folder") {
      const id = await openApp((await appFor(BROWSE_ENTRY)).id);
      if (getTabs().includes(id)) closeTab(id);
      setStartPath(id, `/?host=${encodeURIComponent(pin.host ?? "")}&folder=${encodeURIComponent(pin.id)}`);
      return id;
    }
    const f = await pinnedFile(pin);
    return f ? openHomeFile(f) : (await welcomeFile(pin)).id;
  }
  /** One of the store's apps everyone gets (lib/public-apps.ts): its copy here, or added as its first open adds it. */
  const appFor = async (entry: { id: string }) => homeApps.find((a) => a.bundleId === entry.id) ?? (await storeApp(catalogEntry(entry)!));
  /** The file a pin stands for, among the person's files as Home has them, or as their hosts list them now. None: it is gone, or it is Welcome before its first open. */
  const pinnedFile = async (pin: HomePin) => files.find(isPinned(pin)) ?? (await loadAllFiles()).find(isPinned(pin));
  /** Welcome's file, made when it isn't yet: only Welcome is on Home before its file is. Any other pin whose file is gone says so. */
  async function welcomeFile(pin: HomePin): Promise<LiveFile> {
    if (pin.id !== WELCOME_FILE) throw new Error(`${pin.name} is gone. Its menu takes it off Home.`);
    return findOrCreateLiveFile(await appFor(CANVAS_ENTRY), (all) => all.find((g) => g.id === WELCOME_FILE), { id: WELCOME_FILE, from: "new", title: pin.name });
  }
  /**
   * What a file runs as when Home shows it itself, as a widget (components/FileWidgets.tsx): its app here, and this
   * device's live file for it. One never opened here runs on a live file of the frame's own, kept nowhere, so showing
   * a file doesn't open it (it isn't in Recents), as a file another app shows doesn't (lib/sandbox.ts embedShell).
   */
  async function pinShown(pin: HomePin): Promise<{ appId: string; liveFile: LiveFile }> {
    const f = await pinnedFile(pin);
    if (!f) {
      const liveFile = await welcomeFile(pin);
      return { appId: liveFile.app, liveFile };
    }
    const app = f.install ? await installRef(f.install) : f.app;
    return { appId: app.id, liveFile: f.liveFile ?? { id: crypto.randomUUID(), app: app.id, did: app.bundleId, kind: "cloud", actor: f.liveWorker!, from: "file", createdAt: Date.now() } };
  }
  const openPin = (pin: HomePin) => void pinTab(pin).then(goFromHere(), fail);
  for (const pin of pins) {
    if (pin.kind === "folder") {
      const inside = [
        ...folders.filter((d) => d.host === pin.host && d.parent === pin.id).map((d) => ({ key: d.id, name: d.name, appKey: d.id, folder: true as const })),
        ...files.filter((f) => f.host === pin.host && f.folder === pin.id).map((f) => ({ key: f.key, name: f.title, icon: f.app.icon, appKey: f.app.key, file: true as const })),
      ];
      icons.set(pin.key, {
        key: pin.key,
        name: folders.find((d) => d.host === pin.host && d.id === pin.id)?.name ?? pin.name,
        appKey: pin.key,
        folder: true,
        running: false,
        description: `Folder · ${hostLabel(pin.host ?? "")}`,
        open: () => openPin(pin),
        // As many as its card has room for: five down, and from medium up two across.
        ...(pin.view && { widget: { size: pin.view, rows: inside.slice(0, pin.view === "small" ? 5 : pin.view === "medium" ? 10 : 24) } }),
      });
      continue;
    }
    const f = files.find(isPinned(pin));
    // Its app: the file's, or before the file is made (Welcome) the one here or the store's entry, for its icon and name.
    const app = f?.app ?? homeApps.find((a) => a.bundleId === pin.app) ?? starters().find((e) => e.id === pin.app);
    const what = app ? `${app.name} file` : "File";
    icons.set(pin.key, {
      key: pin.key,
      name: f?.title ?? pin.name,
      icon: app?.icon,
      appKey: pin.app ?? pin.key,
      file: true,
      running: !!f?.liveFile && tabs.includes(f.liveFile.id),
      description: f ? `${what} · ${fileLocation(f)}` : what,
      open: () => openPin(pin),
      ...(pin.view && { widget: { size: pin.view, state: widgetStates[pin.key] } }),
    });
  }
  // The Files app: the one here, or for the App Store's members the store's, which the first click adds. A Files app
  // being removed isn't here (homeApps): the store's stands in, and its add waits until that removal is done
  // (apps.ts appToInstallOver), never reaching the record being erased.
  if (filesApp) icons.set("files", { ...appItem(filesApp), key: "files" });
  else if (store && storeFiles) {
    notHere.set("files", storeFiles);
    icons.set("files", { key: "files", name: storeFiles.name, icon: storeFiles.icon, appKey: storeFiles.id, open: () => openFromStore(storeFiles) });
  }
  if (store) icons.set(STORE_ID, { key: STORE_ID, ...BUILTIN_APPS.store, open: () => navigate(`/apps/${STORE_ID}`) });
  // Agent sessions (src/pages/Agents.tsx) are the cloud's: only signed in.
  if (account === "signed-in") icons.set("agents", { key: "agents", name: "Agents", icon: "/icons/agents.svg", appKey: "agents", open: () => navigate("/agents") });
  icons.set("trash", { key: "trash", name: "Trash", icon: "/icons/trash.svg", appKey: "trash", open: () => setSheet({ kind: "trash" }) });
  // In the person's own order, or by name (the header's View menu): then a drag still moves an icon into the dock or
  // out of it, and one moved among the grid's others goes back to where its name puts it, their own order kept.
  // What the dock starts with: a store app by its copy here, which is one of Home's apps as any other, or by the
  // store's own until the first click adds it.
  const docked = DOCKED.map((key) => {
    const did = DOCKED_APPS[key];
    const here = did && shown.find((a) => a.bundleId === did);
    if (here) return here.id;
    // The store's entry, for its members; Browse's is everyone's (lib/public-apps.ts), signed in or not.
    const entry = (did && store ? catalog?.find((c) => c.id === did) : undefined) ?? (did === BROWSE_ENTRY.id ? catalogEntry(BROWSE_ENTRY) : undefined);
    if (entry) {
      notHere.set(key, entry);
      icons.set(key, { key, name: entry.name, icon: entry.icon, appKey: entry.id, open: () => openFromStore(entry) });
    }
    return key;
  });
  // Not on Home: the icons it leaves to the library, and the ones the person took off it (the bar's Hide from Home),
  // which the library puts back. Trash is no part of the layout: it is the dock's end.
  const off = [...icons.keys()].filter((k) => saved.hidden?.includes(k) && !TUCKED.has(k) && k !== "trash");
  const tucked = [...[...icons.keys()].filter((k) => TUCKED.has(k)), ...off];
  const own = placed([...icons.keys()].filter((k) => !tucked.includes(k) && k !== "trash"), saved, docked);
  const byName = (keys: string[]) => [...keys].sort((a, b) => icons.get(a)!.name.localeCompare(icons.get(b)!.name));
  const layout = dragged ?? (view.sort === "name" ? { ...own, grid: byName(own.grid) } : own);
  // The icons that are picked (useMarquee), in the order they stand in, which the bar beside them acts on (SelectBar)
  // and a drag on one of them moves. Every icon Home shows can be, from when it shows, as aiellie.apps' Apps has it
  // (apps/apps/src/select.ts everyApp): an app, one that isn't here until its first open, one of the shell's own, and
  // in the library the ones taken off Home. Not Trash, which is no part of the layout.
  pickable.current = [...layout.grid, ...layout.dock, ...(showLibrary ? off : [])].filter((id) => icons.has(id));
  const selected = pickable.current.filter((id) => picked.includes(id));
  /** Whether one of the picked is off Home: then the bar puts them all on it. */
  const pickedOff = selected.some((id) => off.includes(id));
  /** Whether Remove is for all the picked ones: the apps, and the ones Home starts with that are on it. Of the shell's own, only the Files app can be, when it is here. */
  const removable = selected.every((id) => appOf(id) || (id.startsWith(STARTER) && !off.includes(id)));
  const pickedInDock = selected.every((id) => layout.dock.includes(id));
  /** Whether the dock has room for all the picked ones. */
  const dockTakes = layout.dock.filter((id) => !selected.includes(id)).length + selected.length <= DOCK_MAX;

  /** Keeps a layout: the shell's own icons, and apps still here, keep their places while hidden. */
  const saveLayout = (next: HomeLayout) => {
    if (view.sort === "name") next = { dock: next.dock, grid: [...own.grid.filter((k) => next.grid.includes(k)), ...next.grid.filter((k) => !own.grid.includes(k))] };
    const home = withHidden(next, saved, (k) => SHELL_KEYS.has(k) || !apps || apps.has(k) || !!pinOf(k));
    setSaved((was) => ({ ...was, ...home }));
    void setHomeLayout(home).catch(fail);
  };
  /** Puts icons (the picked ones, or one's menu's) in the dock, after what is in it, or takes them out of it, to the end of the grid. */
  const dockIcons = (ids: string[], into: boolean) => {
    const next: HomeLayout = { grid: layout.grid.filter((id) => !ids.includes(id)), dock: layout.dock.filter((id) => !ids.includes(id)) };
    next[into ? "dock" : "grid"].push(...ids);
    saveLayout(next);
  };
  /**
   * Takes icons (the picked ones, or one's menu's) off Home, as aiellie.apps' Apps does (apps/apps/src/chosen.tsx
   * every.hide): the library has them, and a toast says so with the way back. Or puts them back on it.
   */
  const hideIcons = (ids: string[], hide: boolean) => {
    const what = ids.some((id) => pinOf(id)) ? "item" : "app";
    const count = ids.length === 1 ? `1 ${what}` : `${ids.length} ${what}s`;
    setOff(ids, hide);
    if (hide && !showLibrary) setPicked([]);
    setAlert({ id: Date.now(), text: hide ? `${count} hidden from Home` : `${count} on Home`, ...(hide && { action: { label: "Undo", run: () => setOff(ids, false) } }) });
  };
  /** Takes a file or a folder off Home: it stays where it is, Browse puts it back, and so does the toast. */
  const unpin = ({ key, ...pin }: HomePin) => {
    setPicked((was) => was.filter((id) => id !== key));
    void removeHomePins([key]).catch(fail);
    setAlert({ id: Date.now(), text: `${icons.get(key)?.name ?? pin.name} removed from Home`, action: { label: "Undo", run: () => void addHomePin(pin).catch(fail) } });
  };
  // The App Store's apps, for its members (the View menu's Store): a press opens the one here, or adds it first.
  const inStore: AppsItem[] =
    showStore && catalog
      ? storeList(catalog, homeApps, "", true)
          .items.filter((item) => !(showLibrary && item.added))
          .map(({ app: c, open }) => ({ key: `store:${c.id}`, name: c.name, icon: c.icon, appKey: c.id, open }))
      : [];
  // Each with its press with Shift or ⌘, which takes it in among the picked ones or lets it go.
  const iconsAt = (keys: string[]) =>
    keys.flatMap((k) => {
      if (!icons.has(k)) return [];
      const choose = pickable.current.includes(k) ? () => setPicked((was) => (was.includes(k) ? was.filter((id) => id !== k) : [...was, k])) : undefined;
      return [{ ...icons.get(k)!, selected: selected.includes(k), running: icons.get(k)!.running ?? running.has(icons.get(k)!.appKey), choose, menu: (x: number, y: number) => setMenu({ kind: "icon", key: k, x, y }) }];
    });
  const notOnHome = [...(showLibrary ? iconsAt(tucked) : []), ...inStore];
  /** What the tips' top tip has Home put up (components/Tips.tsx `shows`): its drop prompt, for Drop an app file. */
  const [tipShows, setTipShows] = useState<TipShows>();
  /** What the page shows is still being read: the apps here, or with the View menu's Store on, the store's. Its skeleton stands for it (SkeletonReveal), and nothing says the page is empty meanwhile. */
  const waiting = (!apps || (showStore && !catalog) || reloading) && !error;
  // A pull from Home's top loads it again in place, the whole of it: its apps and files, every host's, and with them
  // its widgets, which go while it waits. The skeleton stays long enough to be seen (SkeletonReveal shows it after
  // 300 ms), so the pull always says it did something.
  usePullToRefresh(homeRef, () => {
    if (reloading) return;
    setReloading(true);
    setRelist((n) => n + 1);
    void Promise.all([readHome.current(), new Promise((r) => setTimeout(r, 700))]).finally(() => setReloading(false));
  });
  /** How many icons the page shows, the dock's aside: with none, it says how apps get here (.home-empty). */
  const onPage = showAs === "sets" ? (showLibrary ? layout.grid.length + layout.dock.length : 0) + notOnHome.length : layout.grid.length;

  // The files shown as widgets where Home's grid has them now: not in the dock or the list, which show icons.
  const fileWidgets: FileWidget[] =
    apps && !waiting && (showAs === "grid" || showLibrary)
      ? pins.flatMap((pin) => (pin.kind === "file" && pin.view && layout.grid.includes(pin.key) ? [{ key: pin.key, size: pin.view, show: () => pinShown(pin) }] : []))
      : [];
  // A drag moves an icon, or all the picked ones when it is one of them; a touch held still on an app opens its menu.
  const drag = useHomeDrag({
    layout,
    dockMax: DOCK_MAX,
    picked: selected,
    onLift: (key, x, y) => setMenu({ kind: "icon", key, x, y }),
    onDragStart: (ids) => {
      setMenu(null);
      setDragging(true);
      // A drag on an icon that isn't one of the picked lets them go.
      if (!ids.some((id) => selected.includes(id))) setPicked([]);
      // A drag isn't an open: what the press warmed up is let go.
      for (const a of apps?.values() ?? []) {
        unhover(a.id);
        unpress(a.id);
      }
    },
    onMove: setDragged,
    onDrop: (next, changed) => {
      setDragged(null);
      // Once the icons have slid to where they stay (useHomeDrag's SLIDE_MS), so the bar finds them there.
      window.setTimeout(() => setDragging(false), 260);
      if (changed) saveLayout(next);
    },
  });

  // The icon whose menu is open: the app it is when it is one here, and whether the menu is for all the picked ones
  // (it is one of several), as aiellie.apps' Apps has it (apps/apps/src/menu.tsx).
  const menuKey = menu?.kind === "icon" && icons.has(menu.key) ? menu.key : undefined;
  const menuIcon = menuKey ? icons.get(menuKey) : undefined;
  const menuApp = menuKey ? appOf(menuKey) : undefined;
  /** Whether the icon is an app at all: one here, or one that isn't until its first open. The shell's own (the App Store, Agents, Trash) are not. */
  const menuIsApp = !!menuApp || (!!menuKey && notHere.has(menuKey));
  /** The file or folder it is, when it is one put on Home (lib/apps.ts HomePin). */
  const menuPin = menuKey ? pinOf(menuKey) : undefined;
  const menuSeveral = !!menuKey && selected.length > 1 && selected.includes(menuKey);
  const menuOff = !!menuKey && off.includes(menuKey);
  const menuInDock = !!menuKey && layout.dock.includes(menuKey);
  /** Whether the icon is one of Home's own layout, which the dock takes and gives back; and whether the dock has room for it. */
  const menuPlaced = !!menuKey && (menuInDock || layout.grid.includes(menuKey));
  const menuDockRoom = menuInDock || layout.dock.length < DOCK_MAX;
  // The ground: Home but for what is on it. A right-click there, or a long press, opens Add's menu.
  const ground = useLongPress();
  const onGround = (e: { target: EventTarget }) => !(e.target as Element).closest("button, a, .dock, .goo, .home-invited, .select-bar");
  const held = ground.handlers((x, y) => setMenu({ kind: "add", x, y }));
  // From the keyboard, the menu key or Shift+F10 opens Add's menu too, wherever focus is on Home but on an icon with a
  // menu of its own (an app's, which takes the key's contextmenu first): under the focused element, or above the dock
  // when nothing is focused. Never from the header or a dialog over Home.
  useEffect(() => {
    if (sheet) return;
    // The key's contextmenu is sent here, to the focused element (or the page): browsers send none for it with nothing
    // focused, and none for Shift+F10 on a Mac. One the browser sends for the same press is let go.
    let sent: Event | undefined;
    let keyAt = -Infinity;
    /** Home itself, or nothing focused: not the header, Settings or any other dialog over Home, nor a text field. */
    const onHome = (at: Element) =>
      (at === document.body || !!at.closest(".home")) && !document.querySelector("dialog[open]") && !at.closest("[role=menu], [role=dialog], input, textarea, [contenteditable]");
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "ContextMenu" && !(e.key === "F10" && e.shiftKey)) return;
      if (!onHome(document.activeElement && document.activeElement !== document.documentElement ? document.activeElement : document.body)) return;
      e.preventDefault();
      keyAt = performance.now();
      sent = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
      (document.activeElement ?? document.body).dispatchEvent(sent);
    };
    const onMenu = (e: MouseEvent) => {
      if (e !== sent) {
        if (e.isTrusted && e.button === 0 && e.clientX === 0 && e.clientY === 0 && performance.now() - keyAt < 1000) e.preventDefault();
        return;
      }
      sent = undefined;
      if (e.defaultPrevented) return;
      const at = e.target instanceof Element && e.target !== document.documentElement ? e.target : document.body;
      if (!onHome(at)) return;
      e.preventDefault();
      const r = (at === document.body ? document.querySelector(".dock") ?? at : at).getBoundingClientRect();
      setMenu({ kind: "add", x: r.left, y: r.top });
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("contextmenu", onMenu);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("contextmenu", onMenu);
    };
  }, [sheet]);

  const infoApp = sheet?.kind === "info" ? apps?.get(sheet.appId) : undefined;
  const dockItems = apps ? iconsAt(layout.dock) : [];
  const dockEnd: AppsItem[] = apps ? [...iconsAt(["trash"]), { key: "chat", name: "Ask Alto", appKey: "chat", face: true as const, open: toggleChat }] : [];
  return (
    <div
      ref={homeRef}
      // home-dashboard: Home itself, which pulls down to load again (styles.css); Agents' pages are a .home too.
      className="home home-dashboard"
      data-size={view.size}
      onContextMenu={(e) => {
        if (!onGround(e)) return;
        e.preventDefault();
        setMenu({ kind: "add", x: e.clientX, y: e.clientY });
      }}
      onPointerDown={(e) => {
        if (!onGround(e)) return;
        held.onPointerDown(e);
        // A mouse drag from the ground picks the apps it crosses; a click there lets them go.
        marquee.onPointerDown(e);
      }}
      onPointerUp={held.onPointerUp}
      onPointerCancel={held.onPointerCancel}
      onPointerMove={held.onPointerMove}
    >
      <Toasts toasts={error ? [error] : []} top="calc(var(--header-h) + 8px)" onClose={() => setError(null)} />
      <Invited account={account} onAccepted={() => setRelist((n) => n + 1)} />
      {/* Home's own shape once it is known, loading again (a pull): its icons and widgets where they are; until then, any. */}
      <SkeletonReveal
        loading={waiting}
        skeleton={apps && showAs === "grid" ? <AppGrid items={iconsAt(layout.grid)} className="home-grid [&.home-grid]:[--icon:64px] [&.home-grid]:grid-cols-[repeat(auto-fill,minmax(calc(var(--icon)_+_40px),1fr))] [grid-auto-rows:calc(var(--icon)_+_62px)] [&.home-grid]:gap-1 w-full max-w-180 [&.home-grid]:mx-auto [.home-grid>&]:contents [&&.home-grid]:empty:hidden [&>li[data-widget]]:col-[span_2] [&>li[data-widget]]:row-[span_2] [&&.home-grid]:[&>li[data-widget='medium']]:col-[span_4] [&&.home-grid.home-grid]:[&>li[data-widget='large']]:col-[span_4] [&&.home-grid]:[&>li[data-widget='large']]:row-[span_4] [&.home-grid.home-grid]:max-sm:[--icon:60px] [&.home-grid.home-grid]:max-sm:grid-cols-4" skeleton /> : <AppsSkeleton view={showAs === "list" ? "list" : "grid"} />}
      >
        {!apps || waiting ? null : showAs === "list" ? (
          // The same apps as rows in a card, each with what it does.
          // Home's apps as a list (the header's View menu), as aiellie.apps' Apps has it (apps/apps/src/app.css
          // .column, .apps-list): in a column down the middle, as rows in one card. A row is the app's icon, its name
          // over what it is in one muted line, and at its end the button that opens its menu (HomeSheets.tsx AppList),
          // there under the pointer or the keyboard, and always where there is no pointer to hover with.
          <div className="home-column [--row:36px] w-full max-w-160 my-0 mx-auto">
            <AppList items={iconsAt(layout.grid)} />
          </div>
        ) : showAs === "grid" ? (
          // Home's apps.
          // Home's icons as the library or the store takes Home's place, or gives it back: they come up into place.
          <AppGrid items={iconsAt(layout.grid)} className="home-grid [&.home-grid]:[--icon:64px] [&.home-grid]:grid-cols-[repeat(auto-fill,minmax(calc(var(--icon)_+_40px),1fr))] [grid-auto-rows:calc(var(--icon)_+_62px)] [&.home-grid]:gap-1 w-full max-w-180 [&.home-grid]:mx-auto [.home-grid>&]:contents [&&.home-grid]:empty:hidden [&>li[data-widget]]:col-[span_2] [&>li[data-widget]]:row-[span_2] [&&.home-grid]:[&>li[data-widget='medium']]:col-[span_4] [&&.home-grid.home-grid]:[&>li[data-widget='large']]:col-[span_4] [&&.home-grid]:[&>li[data-widget='large']]:row-[span_4] [&.home-grid.home-grid]:max-sm:[--icon:60px] [&.home-grid.home-grid]:max-sm:grid-cols-4 home-swap [animation:home-swap_250ms_cubic-bezier(0.4,0,0.2,1)] motion-reduce:[animation:none]!" drag={drag} listRef={drag.grid} />
        ) : (
          // With a set on (the View menu's Library and Store): the library is Home as it is, a drag and all, and
          // after its apps, in the same grid with nothing between them, the dock's apps (which are in the dock too),
          // then what isn't on Home: what Home leaves to the library or the person took off Home. The store's are
          // the store's apps. Only Home's own are the drag's.
          <div key={sets[0]} className="app-grid [&>li:is([data-id='files'],_[data-id='store'],_[data-id='developer'],_[data-id='settings'],_[data-id='trash'],_[data-id='agents'],_.dock-end)_.icon-tile:not(.monogram)]:rounded-none [&>li:is([data-id='files'],_[data-id='store'],_[data-id='developer'],_[data-id='settings'],_[data-id='trash'],_[data-id='agents'],_.dock-end)_.icon-tile_img]:object-contain list-none m-0 p-0 grid [&>li.is-dragging]:opacity-35 [&>li.is-lifted_.icon-tile]:[transform:scale(1.08)] max-sm:gap-[24px_4px] home-grid [--icon:64px] grid-cols-[repeat(auto-fill,minmax(calc(var(--icon)_+_40px),1fr))] [grid-auto-rows:calc(var(--icon)_+_62px)] gap-1 w-full max-w-180 mx-auto [.home-grid>&]:contents [&&.home-grid]:empty:hidden [&>li[data-widget]]:col-[span_2] [&>li[data-widget]]:row-[span_2] [&&.home-grid]:[&>li[data-widget='medium']]:col-[span_4] [&&.home-grid.home-grid]:[&>li[data-widget='large']]:col-[span_4] [&&.home-grid]:[&>li[data-widget='large']]:row-[span_4] max-sm:[--icon:60px] max-sm:grid-cols-4 home-swap [animation:home-swap_250ms_cubic-bezier(0.4,0,0.2,1)] motion-reduce:[animation:none]!">
            {showLibrary && <AppGrid items={iconsAt(layout.grid)} className="home-grid [&.home-grid]:[--icon:64px] [&.home-grid]:grid-cols-[repeat(auto-fill,minmax(calc(var(--icon)_+_40px),1fr))] [grid-auto-rows:calc(var(--icon)_+_62px)] [&.home-grid]:gap-1 w-full max-w-180 [&.home-grid]:mx-auto [.home-grid>&]:contents [&.home-grid]:empty:hidden [&>li[data-widget]]:col-[span_2] [&>li[data-widget]]:row-[span_2] [&&.home-grid]:[&>li[data-widget='medium']]:col-[span_4] [&&.home-grid.home-grid]:[&>li[data-widget='large']]:col-[span_4] [&&.home-grid]:[&>li[data-widget='large']]:row-[span_4] [&.home-grid.home-grid]:max-sm:[--icon:60px] [&.home-grid.home-grid]:max-sm:grid-cols-4" drag={drag} listRef={drag.grid} />}
            {showLibrary && <AppGrid items={iconsAt(layout.dock)} className="home-grid [&.home-grid]:[--icon:64px] [&.home-grid]:grid-cols-[repeat(auto-fill,minmax(calc(var(--icon)_+_40px),1fr))] [grid-auto-rows:calc(var(--icon)_+_62px)] [&.home-grid]:gap-1 w-full max-w-180 [&.home-grid]:mx-auto [.home-grid>&]:contents [&.home-grid]:empty:hidden [&>li[data-widget]]:col-[span_2] [&>li[data-widget]]:row-[span_2] [&&.home-grid]:[&>li[data-widget='medium']]:col-[span_4] [&&.home-grid.home-grid]:[&>li[data-widget='large']]:col-[span_4] [&&.home-grid]:[&>li[data-widget='large']]:row-[span_4] [&.home-grid.home-grid]:max-sm:[--icon:60px] [&.home-grid.home-grid]:max-sm:grid-cols-4" label="In the Dock" />}
            <AppGrid items={notOnHome} className="home-grid [&.home-grid]:[--icon:64px] [&.home-grid]:grid-cols-[repeat(auto-fill,minmax(calc(var(--icon)_+_40px),1fr))] [grid-auto-rows:calc(var(--icon)_+_62px)] [&.home-grid]:gap-1 w-full max-w-180 [&.home-grid]:mx-auto [.home-grid>&]:contents [&.home-grid]:empty:hidden [&>li[data-widget]]:col-[span_2] [&>li[data-widget]]:row-[span_2] [&&.home-grid]:[&>li[data-widget='medium']]:col-[span_4] [&&.home-grid.home-grid]:[&>li[data-widget='large']]:col-[span_4] [&&.home-grid]:[&>li[data-widget='large']]:row-[span_4] [&.home-grid.home-grid]:max-sm:[--icon:60px] [&.home-grid.home-grid]:max-sm:grid-cols-4" label="Not on Home" />
          </div>
        )}
      </SkeletonReveal>
      {/* The files shown as widgets, themselves: each frame over its widget's card (components/FileWidgets.tsx). */}
      <FileWidgets widgets={fileWidgets} paused={dragging || !!dragged} onState={onWidgetState} />
      {/* Only with no icon on the page, as aiellie.apps' Apps says it (apps/apps/src/apps.tsx .bare): how one gets
          here, what makes one, and the library, which has the dock's and what was taken off Home. It says an app file
          can be dropped here: the tips' Drop an app file points at it, so it is there for that tip too. */}
      {apps && !waiting && (onPage === 0 || tipShows === "drop") && (
        // Home with no apps: a line, "Drop an app file here", and Create and Library under it, in the middle of the
        // whole pane, over it, whatever the grid above takes. Only the row of buttons takes a press, so the ground
        // under the rest is still Home's (a drop, a right-click, the band).
        <div className="home-empty absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-muted-foreground text-ui leading-ui text-center pointer-events-none [animation:home-empty-in_400ms_cubic-bezier(0.215,0.61,0.355,1)_both] [&_p]:m-0 [&>div]:flex [&>div]:flex-wrap [&>div]:justify-center [&>div]:gap-2 [&>div]:pointer-events-auto motion-reduce:[animation:none]!">
          <p>Drop an app file here</p>
          <div>
            {/* The kit's outline button (packages/ui/src/kit/kit.css .outline-btn): a pill with a line around it. */}
            <button type="button" className="outline-btn inline-flex items-center justify-center gap-1.5 h-9 py-0 px-3.5 border-none rounded-full [background:none] [box-shadow:inset_0_0_0_1px_var(--tile-edge)] text-inherit [font-family:inherit] text-[length:inherit] [font-weight:inherit] [font-style:inherit] leading-[inherit] whitespace-nowrap [&:is(:hover,_:focus-visible)]:outline-none [&:is(:hover,_:focus-visible)]:bg-hover" onClick={add.start}>
              Create
            </button>
            <button type="button" className="outline-btn inline-flex items-center justify-center gap-1.5 h-9 py-0 px-3.5 border-none rounded-full [background:none] [box-shadow:inset_0_0_0_1px_var(--tile-edge)] text-inherit [font-family:inherit] text-[length:inherit] [font-weight:inherit] [font-style:inherit] leading-[inherit] whitespace-nowrap [&:is(:hover,_:focus-visible)]:outline-none [&:is(:hover,_:focus-visible)]:bg-hover" onClick={() => setHomeView({ sets: ["library"] })}>
              Library
            </button>
          </div>
        </div>
      )}

      {marquee.rect && <div className="marquee fixed z-5 rounded-[6px] bg-[color-mix(in_srgb,var(--kit-blue)_12%,transparent)] [box-shadow:inset_0_0_0_1px_color-mix(in_srgb,var(--kit-blue)_55%,transparent)] pointer-events-none" style={marquee.rect} aria-hidden />}
      {/* Once the band or the drag lets go, so it isn't in their way: how many are picked, what is done with them, and
          what lets them go, as aiellie.apps' Apps has it (apps/apps/src/chosen.tsx): the Dock and Home in words, the
          rest as icons. */}
      {selected.length > 0 && !marquee.rect && !dragging && (
        <SelectBar ids={selected}>
          {/* In it: how many are picked, a hairline, and what is done with them: the Dock and Home in words, the rest
             as icons. */}
          <span className="select-count flex-none py-0 pr-1.5 pl-2 text-kit-ink-2 text-[length:12px] whitespace-nowrap" role="status">
            {selected.length} selected
          </span>
          <span className="select-line flex-none w-px h-5 my-0 mx-0.5 rounded-[1px] bg-kit-track" />
          {!pickedOff && (pickedInDock || dockTakes) && (
            <button type="button" className="select-act [.select-bar_&]:flex [.select-bar_&]:items-center [.select-bar_&]:gap-1 [.select-bar_&]:py-0 [.select-bar_&]:px-1.5 [.select-bar_&]:text-[length:12px] [.select-bar_&]:font-normal [.select-bar_&]:whitespace-nowrap max-[520px]:[&>span]:hidden" aria-label={pickedInDock ? "Remove from Dock" : "Add to Dock"} onClick={() => dockIcons(selected, !pickedInDock)}>
              <Icon name="pin" />
              <span>{pickedInDock ? "Remove from Dock" : "Add to Dock"}</span>
            </button>
          )}
          <button type="button" className="select-act [.select-bar_&]:flex [.select-bar_&]:items-center [.select-bar_&]:gap-1 [.select-bar_&]:py-0 [.select-bar_&]:px-1.5 [.select-bar_&]:text-[length:12px] [.select-bar_&]:font-normal [.select-bar_&]:whitespace-nowrap max-[520px]:[&>span]:hidden" aria-label={pickedOff ? "Add to Home" : "Hide from Home"} onClick={() => hideIcons(selected, !pickedOff)}>
            <Icon name={pickedOff ? "view" : "view-off"} />
            <span>{pickedOff ? "Add to Home" : "Hide from Home"}</span>
          </button>
          <IconButton label="Open" tip="Open" icon="arrow-up-right-01" onClick={() => void openPicked(selected).catch(fail)} />
          {removable && <IconButton label="Remove" tip="Remove" icon="delete-02" className="danger" onClick={() => void removePicked(selected).catch(fail)} />}
          <span className="select-line flex-none w-px h-5 my-0 mx-0.5 rounded-[1px] bg-kit-track" />
          <IconButton label="Deselect" tip="Deselect" icon="cancel-01" onClick={() => setPicked([])} />
        </SelectBar>
      )}
      {/* A tour of how to get around, while Help's Tips are on (components/Help.tsx): a card a tip, beside what it is about. */}
      <Tips on={view.tips} onShows={setTipShows} />
      {/* The dock: at the bottom of the pane while Home scrolls behind it. */}
      <div className="dock-area sticky bottom-2 z-1 mt-auto pt-4 flex flex-col items-center gap-3 pointer-events-none max-desk:bottom-3 max-desk:pt-8">
        {/* Empty until the apps and the saved layout are read, so the dock never shows icons the person moved out. */}
        {/* Ask Alto, the dock's last icon, past Trash: Alto's face, which opens the chat (components/Sidebar.tsx). */}
        {/* Loading again (a pull), it is its skeleton, as the rest of Home is. */}
        <SkeletonReveal loading={reloading} skeleton={<AppGrid items={dockItems} end={dockEnd} className="dock [&.app-grid]:[--icon:46px] [--dock-pad:7px] [--dock-gap:4px] [--glass:#7878801a] [--glass-low:#78788033] [--glass-light:#fffffff2] [--glass-rim:#ffffff8c] [--glass-shade:#00000024] [--dock-line:#00000012] [&.app-grid]:flex items-end [&.app-grid]:gap-0 max-w-full h-[calc(var(--icon)_+_2_*_var(--dock-pad))] [&.app-grid]:py-[var(--dock-pad)] [&.app-grid]:px-[calc(var(--dock-pad)_-_var(--dock-gap)_/_2)] rounded-[21px] [background:linear-gradient(var(--glass),var(--glass-low))] [box-shadow:inset_0_1.5px_0.5px_var(--glass-light),inset_0_0_0_1px_var(--glass-rim),inset_0_-14px_16px_-12px_var(--glass-light),inset_0_14px_20px_-16px_var(--glass-light),inset_0_0_22px_#ffffff40,0_0_0_0.5px_var(--glass-shade),0_2px_5px_#0000000f,0_16px_40px_var(--glass-shade)] [-webkit-backdrop-filter:blur(22px)_saturate(2.4)_brightness(1.06)] [backdrop-filter:blur(22px)_saturate(2.4)_brightness(1.06)] pointer-events-auto [&.app-grid]:[transition:padding_140ms_cubic-bezier(0.22,1,0.36,1)] dark:[&.app-grid]:[--glass:#ffffff29] dark:[&.app-grid]:[--glass-low:#ffffff0f] dark:[&.app-grid]:[--glass-light:#ffffff59] dark:[&.app-grid]:[--glass-rim:#ffffff24] dark:[&.app-grid]:[--glass-shade:#00000073] dark:[&.app-grid]:[--dock-line:#ffffff21] data-over:[--glass:#78788033] data-over:[--glass-low:#7878804d] dark:[&.app-grid[data-over]]:[--glass:#ffffff3d] dark:[&.app-grid[data-over]]:[--glass-low:#ffffff1f] [&_li]:[--grow:1] [&_li]:[--shift:0px] [&_li]:relative [&_li]:[flex:0_1_calc(var(--icon)_+_var(--dock-gap))] [&_li]:w-[calc(var(--icon)_+_var(--dock-gap))] [&_li]:min-w-0 [&_li]:py-0 [&_li]:px-[calc(var(--dock-gap)_/_2)] [&_li_.icon-tile]:w-full [&_li_.icon-tile]:h-auto [&_li_.icon-tile]:aspect-square [&_li_.icon-tile]:[scale:var(--grow)] [&_li_.icon-tile]:[translate:var(--shift)_0] [&_li_.icon-tile]:[transform-origin:50%_100%] [&_li_.icon-tile]:[transition:scale_140ms_cubic-bezier(0.22,1,0.36,1),translate_140ms_cubic-bezier(0.22,1,0.36,1),transform_0.16s_ease,filter_0.16s_ease,box-shadow_0.16s_ease] [&_li::after]:[translate:var(--shift)_0] [&_li::after]:[transition:translate_140ms_cubic-bezier(0.22,1,0.36,1)] [&_:is(.update-badge,_.status-badge)]:[translate:var(--shift)_0] [&.dock]:[&_:is(.update-badge,_.status-badge)]:[transition:translate_140ms_cubic-bezier(0.22,1,0.36,1)] [&_li:has(:focus-visible)]:[--grow:1.08] [:root:not(.app-reordering)_&:has(li:hover)]:px-[calc(var(--dock-pad)_-_var(--dock-gap)_/_2_+_19px)] [:root:not(.app-reordering)_&_li:hover]:[--grow:1.36] [:root:not(.app-reordering)_&_li:hover~li]:[--shift:19px] [&&.dock]:[:root:not(.app-reordering)_&_li:has(~_li:hover)]:[--shift:-19px] [:root:not(.app-reordering)_&_li:hover+li+li]:[--grow:1.05] [&.dock]:[:root:not(.app-reordering)_&_li:hover+li+li]:[--shift:18px] [&&.dock]:[:root:not(.app-reordering)_&_li:has(+_li_+_li:hover)]:[--grow:1.05] [&&.dock.dock]:[:root:not(.app-reordering)_&_li:has(+_li_+_li:hover)]:[--shift:-18px] [:root:not(.app-reordering)_&_li:hover+li]:[--grow:1.16] [&&.dock.dock]:[:root:not(.app-reordering)_&_li:hover+li]:[--shift:13px] [&&.dock]:[:root:not(.app-reordering)_&_li:has(+_li:hover)]:[--grow:1.16] [&&.dock.dock.dock]:[:root:not(.app-reordering)_&_li:has(+_li:hover)]:[--shift:-13px] motion-reduce:[transition:none]! [&.dock]:motion-reduce:[&_li_.icon-tile]:[transition:none]! [&.dock.dock]:motion-reduce:[&_li::after]:[transition:none]! [&.dock.dock.dock]:motion-reduce:[&_:is(.update-badge,_.status-badge)]:[transition:none]! empty:min-w-[calc(var(--icon)_+_2_*_var(--dock-pad))] empty:invisible [.app-reordering_&:empty]:visible" skeleton />}>
          <AppGrid items={dockItems} end={dockEnd} className="dock [&.app-grid]:[--icon:46px] [--dock-pad:7px] [--dock-gap:4px] [--glass:#7878801a] [--glass-low:#78788033] [--glass-light:#fffffff2] [--glass-rim:#ffffff8c] [--glass-shade:#00000024] [--dock-line:#00000012] [&.app-grid]:flex items-end [&.app-grid]:gap-0 max-w-full h-[calc(var(--icon)_+_2_*_var(--dock-pad))] [&.app-grid]:py-[var(--dock-pad)] [&.app-grid]:px-[calc(var(--dock-pad)_-_var(--dock-gap)_/_2)] rounded-[21px] [background:linear-gradient(var(--glass),var(--glass-low))] [box-shadow:inset_0_1.5px_0.5px_var(--glass-light),inset_0_0_0_1px_var(--glass-rim),inset_0_-14px_16px_-12px_var(--glass-light),inset_0_14px_20px_-16px_var(--glass-light),inset_0_0_22px_#ffffff40,0_0_0_0.5px_var(--glass-shade),0_2px_5px_#0000000f,0_16px_40px_var(--glass-shade)] [-webkit-backdrop-filter:blur(22px)_saturate(2.4)_brightness(1.06)] [backdrop-filter:blur(22px)_saturate(2.4)_brightness(1.06)] pointer-events-auto [&.app-grid]:[transition:padding_140ms_cubic-bezier(0.22,1,0.36,1)] dark:[&.app-grid]:[--glass:#ffffff29] dark:[&.app-grid]:[--glass-low:#ffffff0f] dark:[&.app-grid]:[--glass-light:#ffffff59] dark:[&.app-grid]:[--glass-rim:#ffffff24] dark:[&.app-grid]:[--glass-shade:#00000073] dark:[&.app-grid]:[--dock-line:#ffffff21] data-over:[--glass:#78788033] data-over:[--glass-low:#7878804d] dark:[&.app-grid[data-over]]:[--glass:#ffffff3d] dark:[&.app-grid[data-over]]:[--glass-low:#ffffff1f] [&_li]:[--grow:1] [&_li]:[--shift:0px] [&_li]:relative [&_li]:[flex:0_1_calc(var(--icon)_+_var(--dock-gap))] [&_li]:w-[calc(var(--icon)_+_var(--dock-gap))] [&_li]:min-w-0 [&_li]:py-0 [&_li]:px-[calc(var(--dock-gap)_/_2)] [&_li_.icon-tile]:w-full [&_li_.icon-tile]:h-auto [&_li_.icon-tile]:aspect-square [&_li_.icon-tile]:[scale:var(--grow)] [&_li_.icon-tile]:[translate:var(--shift)_0] [&_li_.icon-tile]:[transform-origin:50%_100%] [&_li_.icon-tile]:[transition:scale_140ms_cubic-bezier(0.22,1,0.36,1),translate_140ms_cubic-bezier(0.22,1,0.36,1),transform_0.16s_ease,filter_0.16s_ease,box-shadow_0.16s_ease] [&_li::after]:[translate:var(--shift)_0] [&_li::after]:[transition:translate_140ms_cubic-bezier(0.22,1,0.36,1)] [&_:is(.update-badge,_.status-badge)]:[translate:var(--shift)_0] [&.dock]:[&_:is(.update-badge,_.status-badge)]:[transition:translate_140ms_cubic-bezier(0.22,1,0.36,1)] [&_li:has(:focus-visible)]:[--grow:1.08] [:root:not(.app-reordering)_&:has(li:hover)]:px-[calc(var(--dock-pad)_-_var(--dock-gap)_/_2_+_19px)] [:root:not(.app-reordering)_&_li:hover]:[--grow:1.36] [:root:not(.app-reordering)_&_li:hover~li]:[--shift:19px] [&&.dock]:[:root:not(.app-reordering)_&_li:has(~_li:hover)]:[--shift:-19px] [:root:not(.app-reordering)_&_li:hover+li+li]:[--grow:1.05] [&.dock]:[:root:not(.app-reordering)_&_li:hover+li+li]:[--shift:18px] [&&.dock]:[:root:not(.app-reordering)_&_li:has(+_li_+_li:hover)]:[--grow:1.05] [&&.dock.dock]:[:root:not(.app-reordering)_&_li:has(+_li_+_li:hover)]:[--shift:-18px] [:root:not(.app-reordering)_&_li:hover+li]:[--grow:1.16] [&&.dock.dock]:[:root:not(.app-reordering)_&_li:hover+li]:[--shift:13px] [&&.dock]:[:root:not(.app-reordering)_&_li:has(+_li:hover)]:[--grow:1.16] [&&.dock.dock.dock]:[:root:not(.app-reordering)_&_li:has(+_li:hover)]:[--shift:-13px] motion-reduce:[transition:none]! [&.dock]:motion-reduce:[&_li_.icon-tile]:[transition:none]! [&.dock.dock]:motion-reduce:[&_li::after]:[transition:none]! [&.dock.dock.dock]:motion-reduce:[&_:is(.update-badge,_.status-badge)]:[transition:none]! empty:min-w-[calc(var(--icon)_+_2_*_var(--dock-pad))] empty:invisible [.app-reordering_&:empty]:visible" label="Dock" drag={drag} listRef={drag.dock} />
        </SkeletonReveal>
      </div>
      {add.dialogs}

      {menu?.kind === "add" && (
        <Menu label="Add" x={menu.x} y={menu.y} onClose={closeMenu}>
          <MenuItem icon="add-01" onClick={add.create}>Create…</MenuItem>
          <MenuItem icon="git-branch" onClick={add.withAgents}>Build with agents</MenuItem>
          <MenuItem icon="file-01" onClick={add.fromFile}>App file…</MenuItem>
          <MenuItem icon="link-01" onClick={add.fromUrl}>Open by URL…</MenuItem>
          {/* Then what a click on the ground can't say: every app picked, or none, and how they are shown. */}
          <MenuSeparator />
          <MenuItem icon="cursor-02" disabled={!pickable.current.length} onClick={() => setPicked(pickable.current)}>Select all</MenuItem>
          {selected.length > 0 && <MenuItem icon="cancel-01" onClick={() => setPicked([])}>Deselect</MenuItem>}
          <MenuSeparator />
          <ViewRows />
        </Menu>
      )}
      {/* On one of several picked icons: what the bar beside them does, for them all. */}
      {menuKey && menuSeveral && (
        <Menu label={`${selected.length} selected`} x={menu!.x} y={menu!.y} onClose={closeMenu}>
          <MenuLabel>{selected.length} selected</MenuLabel>
          <MenuItem icon="arrow-up-right-01" onClick={() => void openPicked(selected).catch(fail)}>Open</MenuItem>
          {!pickedOff && (pickedInDock || dockTakes) && (
            <MenuItem icon="pin" onClick={() => dockIcons(selected, !pickedInDock)}>{pickedInDock ? "Remove from Dock" : "Add to Dock"}</MenuItem>
          )}
          <MenuItem icon={pickedOff ? "view" : "view-off"} onClick={() => hideIcons(selected, !pickedOff)}>{pickedOff ? "Add to Home" : "Hide from Home"}</MenuItem>
          <MenuItem icon="cancel-01" onClick={() => setPicked([])}>Deselect</MenuItem>
          {removable && (
            <>
              <MenuSeparator />
              <MenuItem icon="delete-02" danger onClick={() => void removePicked(selected).catch(fail)}>Remove</MenuItem>
            </>
          )}
        </Menu>
      )}
      {/* On one icon, whatever it is: open it; where it stands (the dock, Home, among the picked); what an app can do
          besides (its info, a download, a fork); and last, apart, Remove. One that isn't here until its first open
          (one Home starts with, one of the store's in the dock) has the same: what takes the app itself adds it
          first (appHere). Trash only opens. */}
      {menuKey && menuIcon && !menuSeveral && (
        <Menu label={menuIcon.name} x={menu!.x} y={menu!.y} onClose={closeMenu}>
          {/* A file or a folder on Home: how it shows among the icons, as a phone's home screen has a widget's sizes
              across its menu's top. The dock holds icons only. */}
          {menuPin && !menuInDock && !menuOff && (
            <>
              <MenuChoices
                label="Show as"
                value={menuPin.view ?? "icon"}
                options={[
                  { value: "icon", label: "Icon", icon: "grid-view" },
                  { value: "small", label: "Small widget", icon: "square" },
                  { value: "medium", label: "Medium widget", icon: "rectangular" },
                  { value: "large", label: "Large widget", icon: "layout-bottom" },
                ]}
                onChange={(view) => void setHomePinView(menuPin.key, view === "icon" ? undefined : view).catch(fail)}
              />
              <MenuSeparator />
            </>
          )}
          <MenuItem icon="arrow-up-right-01" onClick={menuIcon.open}>{menuPin?.kind === "folder" ? "Open in Browse" : "Open"}</MenuItem>
          {menuApp && <MenuItem icon="add-01" onClick={() => void makeNew(menuApp.id).catch(fail)}>New file</MenuItem>}
          {menuKey !== "trash" && (
            <>
              <MenuSeparator />
              {menuIsApp && <MenuItem icon="information-circle" onClick={() => void appHere(menuKey).then((a) => setSheet({ kind: "info", appId: a.id }), fail)}>App info</MenuItem>}
              {menuPlaced && menuDockRoom && (
                <MenuItem icon="pin" onClick={() => dockIcons([menuKey], !menuInDock)}>{menuInDock ? "Remove from Dock" : "Add to Dock"}</MenuItem>
              )}
              {/* One Home starts with keeps nothing: off Home it is removed, which is its Remove below. */}
              {!TUCKED.has(menuKey) && (menuOff || (!menuKey.startsWith(STARTER) && !menuPin)) && (
                <MenuItem icon={menuOff ? "view" : "view-off"} onClick={() => hideIcons([menuKey], !menuOff)}>{menuOff ? "Add to Home" : "Hide from Home"}</MenuItem>
              )}
              {pickable.current.includes(menuKey) && (
                <MenuItem icon={selected.includes(menuKey) ? "cancel-01" : "cursor-02"} onClick={() => setPicked((was) => (was.includes(menuKey) ? was.filter((id) => id !== menuKey) : [...was, menuKey]))}>
                  {selected.includes(menuKey) ? "Deselect" : "Select"}
                </MenuItem>
              )}
              {/* An app from a website has no file to save or fork; one that isn't here yet is the store's, which has. */}
              {menuIsApp && !menuApp?.remote && (
                <>
                  <MenuSeparator />
                  <MenuItem
                    icon="download-01"
                    onClick={() => void appHere(menuKey).then((a) => downloadApp(a.id)).catch((e: Error) => setError({ title: `Could not save ${menuIcon.name}`, detail: e.message }))}
                  >
                    Download
                  </MenuItem>
                  <MenuItem icon="git-fork" onClick={() => void appHere(menuKey).then((a) => fork.start(a)).catch(fail)}>
                    Fork…
                  </MenuItem>
                </>
              )}
              {/* A file or a folder keeps nothing here: off Home it is where it was, and Browse puts it back. */}
              {menuPin && !menuOff && (
                <>
                  <MenuSeparator />
                  <MenuItem icon="remove-circle" danger onClick={() => unpin(menuPin)}>
                    {menuPin.view ? "Remove widget" : "Remove from Home"}
                  </MenuItem>
                </>
              )}
              {(menuApp || (menuKey.startsWith(STARTER) && !menuOff)) && (
                <>
                  <MenuSeparator />
                  <MenuItem icon="delete-02" danger onClick={() => (menuApp ? void confirmRemoveApps([menuApp]).catch(fail) : setOff([menuKey], true))}>
                    Remove
                  </MenuItem>
                </>
              )}
            </>
          )}
        </Menu>
      )}
      {infoApp && (
        <Suspense fallback={null}>
          <AppInfo
            app={infoApp}
            onClose={() => setSheet(null)}
            onOpen={() => {
              setSheet(null);
              void launch(infoApp.id);
            }}
            onFork={
              forkRefusal(infoApp)
                ? undefined
                : () => {
                    setSheet(null);
                    void fork.start(infoApp).catch(fail);
                  }
            }
            files={{
              files: files.filter((f) => f.app.id === infoApp.id),
              onOpen: (f) => {
                setSheet(null);
                void openHomeFile(f).then(go, fail);
              },
              onNew: () => {
                setSheet(null);
                void makeNew(infoApp.id).catch(fail);
              },
            }}
          />
        </Suspense>
      )}
      {sheet?.kind === "trash" && (
        <Trash files={trashed} onClose={() => setSheet(null)} onChanged={() => setRelist((n) => n + 1)} onError={fail} />
      )}
      {fork.dialog}
      {sheet?.kind === "confirm" && (
        <ConfirmDialog
          // Each confirm is its own dialog: a closing one's late close event never closes the next.
          key={sheetKey(sheet)}
          title={sheet.title}
          text={sheet.text}
          action={sheet.action}
          onClose={() => {
            const mine = sheet;
            setSheet((s) => (s === mine ? null : s));
          }}
          // Up until it's done; a run that asks something next (Fork's files) has put its own sheet up by then.
          onConfirm={() => {
            const mine = sheet;
            const done = () => setSheet((s) => (s === mine ? null : s));
            return mine.run().then(done, (e: unknown) => {
              done();
              fail(e);
            });
          }}
        />
      )}
    </div>
  );
}
