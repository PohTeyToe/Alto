import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AgentDots } from "../components/AgentDots";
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
import { Menu, MenuItem, MenuSeparator } from "../components/Menu";
import { SkeletonReveal } from "../components/SkeletonReveal";
import { useHomeDrag, type HomeLayout } from "../components/useHomeDrag";
import { SelectBar } from "../components/SelectBar";
import { choosesAll, useMarquee } from "../components/useMarquee";
import { IconButton } from "../components/Button";
import { Icon } from "../components/Icon";
import { HomeTabs, type HomePage } from "../components/HomeNav";
import { useIsMobile } from "../components/Panels";
import { AppIcon } from "../components/AppIcon";
import { openApp } from "../lib/files";
import { getTabInfo, openTab, useTabInfoVersion, useTabs } from "../lib/tabs";
import { downloadApp, getApp, getHomeLayout, listApps, removeHomeStarter, onAppsChanged, setHomeLayout, type AppSummary, type SavedHome } from "../lib/apps";
import { forkRefusal } from "../lib/fork";
import { useForkFlow } from "../components/ForkFlow";
import { catalogEntry, loadCatalog, loadUnpublished, useStoreAccess, type CatalogApp } from "../lib/catalog";
import { listDevApps, promotedApp, type DevAppSummary } from "../lib/dev-store";
import { STARTERS } from "../lib/public-apps";
import { storeFilesApp, useOpenApp } from "../lib/use-open-app";
import { BROWSE_APP_DID, isFilesApp } from "../lib/files-app";
import { CloudError, useAccount, type CloudTrashed } from "../lib/cloud";
import { signIn } from "../lib/sign-in";
import { Toasts, type Toast } from "alto-ui/kit/toasts";
import { onHostsChanged } from "../lib/live-workers/saved-hosts";
import type { LiveWorkerEntry, HostFile } from "../lib/live-workers/hosts";
import type { TrashEntry } from "../lib/backend";
import {
  homeFiles,
  listAllLiveWorkers,
  newFile,
  findOpen,
  openHomeFile,
  trashFiles,
  type HostName,
} from "../lib/files";
import { hiddenLiveWorkers, listLiveFiles, onLiveFilesChanged, removeAppsConfirm, type LiveFile } from "../lib/live-files";
import { removeApps, takeRemoveFailure, useRemovals } from "../lib/remove-app";
import { openSettings } from "../lib/sandbox";
import { setHomeView, useHomeView } from "../lib/home-view";
import { BUILTIN_APPS, STORE_ID } from "../lib/tab-ids";
import { hover, press, unhover, unpress } from "../lib/opening";
import { releaseLabel } from "../lib/swbn/release";
import { AltoFace } from "../components/AltoFace";
import { toggleChat } from "../components/Sidebar";

/** A menu at a point: Add's, from the ground; an app's, from its icon. */
type HomeMenu = { kind: "add"; x: number; y: number } | { kind: "starter"; id: string; name: string; x: number; y: number } | { kind: "app"; appId: string; x: number; y: number };

type Sheet =
  | { kind: "info"; appId: string }
  | { kind: "trash" }
  | { kind: "confirm"; title: string; text: string; action: string; run: () => Promise<void> };

const sheetKeys = new WeakMap<object, number>();
let sheetCount = 0;
const sheetKey = (s: object) => sheetKeys.get(s) ?? (sheetKeys.set(s, ++sheetCount), sheetCount);

const AppInfo = lazy(() => import("../components/AppInfo").then((m) => ({ default: m.AppInfo })));

/** The most the dock holds before Trash: its own icons and three more. On a phone its icons shrink to fit (styles.css .dock). */
const DOCK_MAX = 7;
/**
 * What the dock starts with, in this order: the App Store, and two of the store's apps, Browse and Alto examples.
 * Trash is after them, always: at the dock's end, past a line, and no drag moves it (it is not in the layout). Agents
 * starts among Home's; the shell's other icons are the library's (TUCKED).
 */
const DOCKED = [STORE_ID, "browse", "examples"];
/**
 * What Home leaves to the library (the View menu's Library), whoever is signed in and wherever it runs: the Files app,
 * Developer and Settings. A place an older layout saved for one is not used. Each is also reached another way: Quick
 * Open, Settings in the account's menu, Files among a phone's pages.
 */
const TUCKED = new Set(["files", "developer", "settings"]);
/**
 * Every icon of the shell's own, by its key: each keeps its saved place while it is hidden for now (Agents signed out,
 * the store's Files while the catalog loads, the App Store offline), so a drag meanwhile doesn't drop it (saveLayout).
 * DOCKED only says where some of them start.
 */
const SHELL_KEYS = new Set([STORE_ID, "files", "developer", "agents", "settings", "browse", "examples"]);
/** The store's apps among them, by their DIDs: each is its copy here, or, for the store's members, the store's until the first click adds it. */
const DOCKED_APPS: Record<string, string> = { browse: BROWSE_APP_DID, examples: "did:web:appos.assistant-ui.workers.dev:mint:assistant-ui:examples" };
/**
 * What a signed-out Home starts with, on the desktop (lib/public-apps.ts STARTERS: Stickies, Markdown, Frame and Draw): their folders
 * here are public, so they are for everyone, not only the App Store's members, and each entry is the catalog's. One is
 * there until the person has the app, which the first click adds, or removes the icon.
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
 * each one that is open. On a phone it is a phone's home screen: the icons four to a row, Home's pages (Chat, Files,
 * Bots and those to come) in a bar where a phone has Search, and the dock under it (styles.css,
 * components/HomeNav.tsx). The dock starts with DOCKED: the App Store for its members (src/store), and the store's
 * Browse and Alto examples; and it ends with Trash, past a line, which no drag moves (it is not in the layout).
 * Agents (agent sessions, signed in) starts among Home's; the Files app, Developer (where drafts are until they are
 * added here) and Settings are the library's (TUCKED). A drag moves any other icon among the others, into the dock or
 * out of it, and the layout is kept (lib/apps.ts setHomeLayout). A right-click or a long press on the ground opens
 * Add's menu; on an app, the app's.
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
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  /** Apps being removed (lib/remove-app.ts): gone from Home at the tap, back with the error if their removal fails. */
  const { removing, failure: removeFailure } = useRemovals();
  const [relist, setRelist] = useState(0);
  /**
   * What went wrong, as the kit's card toast (alto-ui/kit/toasts): Alto's mark, what happened over what it is about,
   * and the way on, under the header.
   */
  const [error, setAlert] = useState<Toast | null>(null);
  const setError = (alert: { title: string; detail?: string; action?: Toast["action"] } | null) =>
    setAlert(alert && { id: Date.now(), text: alert.title, problem: true, media: <img src="/icons/icon.svg" alt="" draggable={false} />, ...(alert.detail !== undefined && { detail: alert.detail }), ...(alert.action && { action: alert.action }) });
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
  /** A phone, or a window as narrow: Home is a phone's. Wider, a Mac's. */
  const phone = useIsMobile();
  const homeRef = useRef<HTMLDivElement>(null);
  // The apps with a tab open, by their keys: each has a dot under it in the dock.
  const tabs = useTabs();
  useTabInfoVersion();
  const running = new Set(tabs.map((id) => getTabInfo(id)?.appKey));

  // This device's apps and files.
  useEffect(() => {
    let stale = false;
    const refresh = () =>
      void Promise.all([listApps(), listLiveFiles(), hiddenLiveWorkers(), getHomeLayout()]).then(
        ([list, all, hide, home]) => {
          if (stale) return;
          setSaved(home);
          setApps(new Map(list.map((a) => [a.id, a])));
          setLiveFiles(all);
          setHidden(hide);
        },
        (e: Error) => setError({ title: e.message }),
      );
    refresh();
    const offApps = onAppsChanged(refresh);
    const offLiveFiles = onLiveFilesChanged(refresh);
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

  /** Remove for one app or the picked ones: one question for them all, counted now. */
  async function confirmRemoveApps(list: AppSummary[]) {
    const { local, ...ask } = await removeAppsConfirm(list);
    setSheet({
      kind: "confirm",
      ...ask,
      run: async () => {
        setPicked((was) => was.filter((id) => !list.some((a) => a.id === id)));
        void removeApps(list.map((a, i) => ({ id: a.id, local: local[i] })));
      },
    });
  }

  /** Open for the picked apps: a tab each, and the last one shown. */
  async function openApps(ids: string[]) {
    const open = goFromHere();
    let last: string | undefined;
    for (const id of ids) openTab((last = await openApp(id)));
    if (last) open(last);
  }

  // Fork: its confirm, the app, then its owner is asked about the original's files they own (components/ForkFlow.tsx).
  const fork = useForkFlow({ onFilesForked: () => setRelist((n) => n + 1), onError: fail });

  const appItem = (a: AppSummary): AppsItem => ({
    key: a.id,
    name: a.name,
    icon: a.icon,
    appKey: a.key,
    update: a.updates?.available && releaseLabel(a.updates.available),
    open: () => void launch(a.id),
    press: () => press(a.id, () => findOpen(a.id)),
    unpress: () => unpress(a.id),
    hover: () => hover(a.id, () => findOpen(a.id)),
    unhover: () => unhover(a.id),
    menu: (x, y) => setMenu({ kind: "app", appId: a.id, x, y }),
    choose: () => setPicked((was) => (was.includes(a.id) ? was.filter((id) => id !== a.id) : [...was, a.id])),
  });

  // The Files app is one of the shell's own icons, not one of the apps: the one here, or for the App Store's members
  // the store's, which the first click adds.
  const filesApp = [...(apps?.values() ?? [])].find((a) => isFilesApp(a.bundleId));
  // The store's catalog, for the icons Home has of the store's while there is no copy here (Files, and the dock's Browse
  // and Alto examples), and for the View menu's Store.
  // The sets Home shows (the View menu's Library, Store and Developer), which take it over while there are any: the
  // store's only for its members.
  const sets = view.sets.filter((set) => set !== "store" || store);
  const showAs = sets.length ? "sets" : view.show;
  const showLibrary = sets.includes("library");
  const showStore = sets.includes("store");
  useEffect(() => {
    if (!store) return;
    let stale = false;
    void loadCatalog().then((list) => !stale && setCatalog(list), () => {});
    return () => {
      stale = true;
    };
  }, [store]);
  const storeFiles = storeFilesApp(catalog ?? []);
  // Developer's, for the View menu's Developer: the repository's apps the store doesn't list yet (for the store's
  // members), and the person's drafts.
  const showDeveloper = sets.includes("developer");
  const [unpublished, setUnpublished] = useState<CatalogApp[]>([]);
  const [drafts, setDrafts] = useState<DevAppSummary[]>([]);
  useEffect(() => {
    if (!showDeveloper) return;
    let stale = false;
    if (store) void loadUnpublished().then((list) => !stale && setUnpublished(list), () => {});
    void listDevApps().then((list) => !stale && setDrafts(list), () => {});
    return () => {
      stale = true;
    };
  }, [store, showDeveloper]);

  // Every icon on Home by its key: an app's id, or one of the shell's own (SHELL_KEYS).
  const shown = [...(apps?.values() ?? [])].filter((a) => a !== filesApp && !removing.has(a.id));
  const icons = new Map<string, AppsItem>(shown.map((a) => [a.id, appItem(a)]));
  // Signed out (or where there is no sign-in), Home starts with the apps everyone gets: each until the person has it or removes it.
  const first = apps && (account === "signed-out" || account === "unavailable") ? starters().filter((e) => !saved.noStarters?.includes(e.id) && !shown.some((a) => a.bundleId === e.id)) : [];
  for (const e of first) {
    icons.set(`starter:${e.id}`, { key: `starter:${e.id}`, name: e.name, icon: e.icon, appKey: e.id, open: () => openFromStore(e), menu: (x, y) => setMenu({ kind: "starter", id: e.id, name: e.name, x, y }) });
  }
  // The Files app: the one here, or for the App Store's members the store's, which the first click adds.
  if (filesApp) icons.set("files", { ...appItem(filesApp), key: "files", choose: undefined });
  else if (store && storeFiles) icons.set("files", { key: "files", name: storeFiles.name, icon: storeFiles.icon, appKey: storeFiles.id, open: () => openFromStore(storeFiles) });
  const filesIcon = icons.get("files");
  if (store) icons.set(STORE_ID, { key: STORE_ID, ...BUILTIN_APPS.store, open: () => navigate(`/apps/${STORE_ID}`) });
  icons.set("developer", { key: "developer", name: "Developer", icon: "/icons/developer.svg", appKey: "developer", open: () => navigate("/dev") });
  // Agent sessions (src/pages/Agents.tsx) are the cloud's: only signed in.
  if (account === "signed-in") icons.set("agents", { key: "agents", name: "Agents", icon: "/icons/agents.svg", appKey: "agents", open: () => navigate("/agents") });
  icons.set("settings", { key: "settings", name: "Settings", icon: "/icons/settings.svg", appKey: "settings", open: () => openSettings() });
  icons.set("trash", { key: "trash", name: "Trash", icon: "/icons/trash.svg", appKey: "trash", open: () => setSheet({ kind: "trash" }) });
  // In the person's own order, or by name (the header's View menu): then a drag still moves an icon into the dock or
  // out of it, and one moved among the grid's others goes back to where its name puts it, their own order kept.
  // What the dock starts with: a store app by its copy here, which is one of Home's apps as any other, or by the
  // store's own until the first click adds it.
  const docked = DOCKED.map((key) => {
    const did = DOCKED_APPS[key];
    const here = did && shown.find((a) => a.bundleId === did);
    if (here) return here.id;
    const entry = did && store ? catalog?.find((c) => c.id === did) : undefined;
    if (entry) icons.set(key, { key, name: entry.name, icon: entry.icon, appKey: entry.id, open: () => openFromStore(entry) });
    return key;
  });
  // Not on Home: the icons it leaves to the library. Trash is no part of the layout: it is the dock's end.
  const tucked = [...icons.keys()].filter((k) => TUCKED.has(k));
  const own = placed([...icons.keys()].filter((k) => !tucked.includes(k) && k !== "trash"), saved, docked);
  const byName = (keys: string[]) => [...keys].sort((a, b) => icons.get(a)!.name.localeCompare(icons.get(b)!.name));
  const layout = dragged ?? (view.sort === "name" ? { ...own, grid: byName(own.grid) } : own);
  // The apps that are picked (useMarquee), in the order they stand in, which the bar beside them acts on (SelectBar)
  // and a drag on one of them moves. Apps only: the shell's own icons, Files among them, can't be removed.
  const selected = [...layout.grid, ...layout.dock].filter((id) => picked.includes(id) && apps?.has(id) && icons.has(id));
  pickable.current = [...layout.grid, ...layout.dock].filter((id) => apps?.has(id) && icons.has(id));
  const pickedInDock = selected.every((id) => layout.dock.includes(id));
  /** Whether the dock has room for all the picked ones. */
  const dockTakes = layout.dock.filter((id) => !selected.includes(id)).length + selected.length <= DOCK_MAX;

  /** Keeps a layout: the shell's own icons, and apps still here, keep their places while hidden. */
  const saveLayout = (next: HomeLayout) => {
    if (view.sort === "name") next = { dock: next.dock, grid: [...own.grid.filter((k) => next.grid.includes(k)), ...next.grid.filter((k) => !own.grid.includes(k))] };
    const home = withHidden(next, saved, (k) => SHELL_KEYS.has(k) || !apps || apps.has(k));
    setSaved((was) => ({ ...was, ...home }));
    void setHomeLayout(home).catch(fail);
  };
  /** Puts the picked apps in the dock, after what is in it, or takes them out of it, to the end of the grid. */
  const dockPicked = (into: boolean) => {
    const next: HomeLayout = { grid: layout.grid.filter((id) => !selected.includes(id)), dock: layout.dock.filter((id) => !selected.includes(id)) };
    next[into ? "dock" : "grid"].push(...selected);
    saveLayout(next);
  };
  // The App Store's apps, for its members (the View menu's Store): a press opens the one here, or adds it first. Beside
  // the library, only the ones that aren't here: the library has the others.
  const inStore: AppsItem[] =
    showStore && catalog
      ? storeList(catalog, apps?.values() ?? [], "", true)
          .items.filter((item) => !(showLibrary && item.added))
          .map(({ app: c, open }) => ({ key: `store:${c.id}`, name: c.name, icon: c.icon, appKey: c.id, open }))
      : [];
  // Developer's: an unlisted app opens as a store app does, or, with no build uploaded yet, Developer opens, where it
  // can be run from its source; a draft opens there to edit. A draft put on Home is that app there, not a draft.
  const inDeveloper: AppsItem[] = !showDeveloper
    ? []
    : [
        ...storeList(unpublished, apps?.values() ?? [], "", true)
          .items.filter((item) => !(showLibrary && item.added))
          .map(({ app: c, added, open }) => ({ key: `store:${c.id}`, name: c.name, icon: c.icon, appKey: c.id, open: added || c.latest ? open : () => navigate("/dev") })),
        ...drafts.filter((d) => !promotedApp(d, apps ?? new Map())).map((d) => ({ key: `draft:${d.id}`, name: d.name, icon: d.icon, appKey: d.id, open: () => navigate(`/dev/${d.id}`) })),
      ];
  const iconsAt = (keys: string[]) =>
    keys.flatMap((k) => (icons.has(k) ? [{ ...icons.get(k)!, selected: selected.includes(k), running: running.has(icons.get(k)!.appKey) }] : []));

  // A drag moves an icon, or all the picked ones when it is one of them; a touch held still on an app opens its menu.
  const drag = useHomeDrag({
    layout,
    dockMax: DOCK_MAX,
    picked: selected,
    onLift: (key, x, y) => icons.get(key)?.menu?.(x, y),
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

  const menuApp = menu?.kind === "app" ? apps?.get(menu.appId) : undefined;
  // The ground: Home but for what is on it. A right-click there, or a long press, opens Add's menu.
  const ground = useLongPress();
  const onGround = (e: { target: EventTarget }) => !(e.target as Element).closest("button, a, .dock, .home-tabs, .goo, .ask-ai, .home-invited, .select-bar");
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
  // Home's pages, on a phone. Apps and Cloud are to come: shown, but nothing to press yet. Files is the Files app, as the dock's
  // Files icon opens it, with the app's own icon for its glyph.
  const pages: HomePage[] = [
    { name: "Home", icon: "home-01", current: true },
    { name: "Chat", glyph: <AgentDots />, open: () => navigate("/dev/chat") },
    { name: "Files", glyph: <AppIcon name="Files" icon={filesIcon?.icon} appKey={filesIcon?.appKey ?? "files"} />, className: "home-tab-app", open: filesIcon?.open },
    { name: "Apps", icon: "grid-view", soon: true },
    { name: "Cloud", icon: "cloud", soon: true },
    { name: "Bots", icon: "robot-01", open: () => navigate("/agents") },
  ];

  return (
    <div
      ref={homeRef}
      className="home"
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
      <SkeletonReveal loading={!apps && !error} skeleton={<AppsSkeleton view={showAs === "list" ? "list" : "grid"} />}>
        {!apps ? null : showAs === "grid" ? (
          <AppGrid items={iconsAt(layout.grid)} className="home-grid" drag={drag} listRef={drag.grid} />
        ) : showAs === "list" ? (
          // The same apps as rows in a card, each with what it does.
          <div className="home-column">
            <AppList items={iconsAt(layout.grid)} />
          </div>
        ) : (
          // The sets that are on, as icons, one after the other: the library (every app of the person's: the ones on
          // Home, then the ones in the dock, then the ones Home leaves to it), the store's, Developer's.
          <div className="home-column">
            <AppGrid items={[...(showLibrary ? [...iconsAt(layout.grid), ...iconsAt(layout.dock), ...iconsAt(["trash"]), ...iconsAt(tucked)] : []), ...inStore, ...inDeveloper]} className="library-grid" />
          </div>
        )}
      </SkeletonReveal>
      {/* With no apps, as aiellie.apps' Apps says it (apps/apps/src/apps.tsx .bare): how one gets here, what makes one,
          and the library, which has the dock's and what Home leaves to it. */}
      {apps && !shown.length && !first.length && showAs !== "sets" && (
        <div className="home-empty">
          <p>Drop an app file here</p>
          <div>
            <button type="button" className="outline-btn" onClick={add.start}>
              Create
            </button>
            <button type="button" className="outline-btn" onClick={() => setHomeView({ sets: ["library"] })}>
              Library
            </button>
          </div>
        </div>
      )}

      {marquee.rect && <div className="marquee" style={marquee.rect} aria-hidden />}
      {/* Once the band or the drag lets go, so it isn't in their way: how many are picked, what is done with them, and what lets them go. */}
      {selected.length > 0 && !marquee.rect && !dragging && (
        <SelectBar ids={selected}>
          <span className="select-count" role="status">
            {selected.length} selected
          </span>
          <span className="select-line" />
          <button type="button" className="select-act" onClick={() => void openApps(selected).catch(fail)}>
            <Icon name="arrow-up-right-01" />
            Open
          </button>
          {(pickedInDock || dockTakes) && (
            <button type="button" className="select-act" onClick={() => dockPicked(!pickedInDock)}>
              <Icon name="pin" />
              {pickedInDock ? "Remove from Dock" : "Add to Dock"}
            </button>
          )}
          <IconButton
            label="Remove"
            tip="Remove"
            icon="delete-02"
            className="danger"
            onClick={() => void confirmRemoveApps(selected.flatMap((id) => apps?.get(id) ?? [])).catch(fail)}
          />
          <span className="select-line" />
          <IconButton label="Deselect" tip="Deselect" icon="cancel-01" onClick={() => setPicked([])} />
        </SelectBar>
      )}
      <div className="dock-area">
        {/* Over the dock on a phone: Home's pages, and Alto. On a desktop Alto is in the corner. Its face opens the chat, in the shell's sidebar. */}
        <div className="home-bar">
          {phone && <HomeTabs pages={pages} />}
          <div className="ask-ai">
            <button type="button" className="ask-ai-trigger" aria-label="Chat with Alto" onClick={toggleChat}>
              <AltoFace size={48} />
            </button>
          </div>
        </div>
        {/* Empty until the apps and the saved layout are read, so the dock never shows icons the person moved out. */}
        <AppGrid items={apps ? iconsAt(layout.dock) : []} end={apps ? iconsAt(["trash"]) : []} className="dock" label="Dock" drag={drag} listRef={drag.dock} />
      </div>
      {add.dialogs}

      {menu?.kind === "add" && (
        <Menu label="Add" x={menu.x} y={menu.y} onClose={closeMenu}>
          <MenuItem icon="add-01" onClick={add.create}>Create…</MenuItem>
          <MenuItem icon="git-branch" onClick={add.withAgents}>Build with agents</MenuItem>
          <MenuSeparator />
          <MenuItem icon="file-01" onClick={add.fromFile}>App file…</MenuItem>
          <MenuItem icon="link-01" onClick={add.fromUrl}>Open by URL…</MenuItem>
        </Menu>
      )}
      {menu?.kind === "starter" && (
        <Menu label={menu.name} x={menu.x} y={menu.y} onClose={closeMenu}>
          <MenuItem icon="delete-02" danger onClick={() => void removeHomeStarter(menu.id).catch(fail)}>Remove</MenuItem>
        </Menu>
      )}
      {menuApp && (
        <Menu label={menuApp.name} x={menu!.x} y={menu!.y} onClose={closeMenu}>
          <MenuItem icon="add-01" onClick={() => void makeNew(menuApp.id).catch(fail)}>New</MenuItem>
          <MenuItem icon="information-circle" onClick={() => setSheet({ kind: "info", appId: menuApp.id })}>App info</MenuItem>
          {!menuApp.remote && (
            <MenuItem
              icon="download-01"
              onClick={() => void downloadApp(menuApp.id).catch((e: Error) => setError({ title: `Could not save ${menuApp.name}`, detail: e.message }))}
            >
              Download
            </MenuItem>
          )}
          {!forkRefusal(menuApp) && (
            <MenuItem icon="git-fork" onClick={() => void fork.start(menuApp).catch(fail)}>
              Fork…
            </MenuItem>
          )}
          <MenuSeparator />
          <MenuItem icon="delete-02" danger onClick={() => void confirmRemoveApps([menuApp]).catch(fail)}>Remove</MenuItem>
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
