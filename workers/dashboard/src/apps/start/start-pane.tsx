import { lazy, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { FileName, extOf } from "../../components/file-name";
import { AppIcon } from "../../components/app-icon";
import { Button, IconButton, ghostButton } from "../../components/button";
import { AccountButton } from "../../shell/header/header-menus";
import { NavOpen } from "../../shell/sidebar/nav-sidebar";
import { PageBar, PagePanels, PanelCard, TellPanePanels, usePagePanels, type PanelItem } from "../../shell/panels/page-panels";
import { Wallpaper } from "../../shell/home/wallpaper";
import { Menu, MenuItem, MenuSeparator, MenuSub } from "../../components/menu";
import { HostIcon } from "../../components/glyph";
import { Icon } from "../../components/icon";
import { Skeleton, SkeletonWait } from "../../components/skeleton-reveal";
import { FileWidgets, WIDGET_SLOT, type FileWidget, type WidgetState } from "../../files/browser/file-widgets";
import { ago } from "alto-ui/ago";
import { escapes } from "alto-ui/keys";
import { chooses, choosesAll, useMarquee } from "alto-ui/marquee";
import { asQueued, isDevBuild, type InstalledApp } from "../records/model";
import { getApp, onAppsChanged } from "../records/store";
import { loadOwnFiles, ownFolders, startLists, type Own, type OwnFiles } from "../../files/app-scope";
import { canRename, changeFile } from "../../files/change-file";
import { useAccount } from "../../account/session";
import { openApp, openMakesFile } from "../../files/opening/open-app";
import { appOnHome, isOnHome, removeListed } from "../../files/library";
import { tabAt } from "../../shell/tabs/navigation/addresses";
import { deleteAsk, deleteGuards } from "../../files/trash/delete-question";
import { ConfirmDialog } from "../../components/home-sheets";
import { SelectBar, selectAct, selectCount, selectLine } from "../../shell/home/select-bar";
import { PinButton } from "../../components/pin-button";
import { appPin, setPinned, usePinned } from "../../lib/pinned";
import { noteAppOpened } from "../../lib/opened-apps";
import { onLiveFilesChanged, type LiveFile } from "../../files/livefile/records";
import { onHostsChanged } from "../../runtime/live-workers/saved-hosts";
import { accountNeeded, newHosts, pickFiles, saveFile } from "../../files/picker/picker";
import { signIn } from "../../account/sign-in/sign-in";
import { askHostsAgain } from "../../runtime/live-workers/hosts";
import { CLOUD } from "../../lib/live-workers/model";
import { launch } from "../../runtime/sandbox/sandbox";
import { frameAllowFor, grantsOf } from "../../runtime/permissions/permissions";
import { ready } from "../../lib/opening";
import { useOpenApp } from "../../files/opening/use-open-app";
import { NewFilePanel } from "./new-file-panel";
import { servesMcp } from "../bundles/manifest";
import { takesUpdates } from "../updates/updates";
import { useFiles } from "../../files/listing/use-files";
import { LazyPart } from "../../components/error-boundary";
import { useAddMenu } from "../new-app";
import { closeTab, setTabInfo } from "../../shell/tabs/tabs";
import { startAppId } from "../../shell/tabs/tab-ids";
import { become, pickedHere } from "./become";
import { alone, errorLine, floatBar, appMessage, appPane, appLoading, appStage, appFrame, barFocus, marqueeBand } from "../../components/looks";
import { downloadApp } from "../install/bundle-file";
import { DEVICE, hostInSentence } from "../../files/location";
import { savedName } from "../../files/listing/entries";
import { liveFileForLiveWorker, openHomeFile } from "../../files/opening/open-file";
import { keepsFilesOnHosts, makeFile, newOf, newPlace } from "../../files/create";
import { filesUnread } from "../../files/listing/unread";

const RenameDialog = lazy(() => import("../../components/rename-dialog").then((m) => ({ default: m.RenameDialog })));
const AppInfoPanel = lazy(() => import("../../components/app-info").then((m) => ({ default: m.AppInfoPanel })));
const AppUpdatesPanel = lazy(() => import("../../components/app-info").then((m) => ({ default: m.AppUpdatesPanel })));
const AppToolsPanel = lazy(() => import("../../components/app-info").then((m) => ({ default: m.AppToolsPanel })));

/**
 * An app's own start page (alto.startPage): the app itself, run without a file. It lists its files and asks the
 * shell to open or make one, which opens in a tab of its own; this one stays, the app's home.
 */
function OwnStart({ id, app }: { id: string; app: InstalledApp }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [loaded, setLoaded] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const build = app.bundleHash ?? app.hash;
  useEffect(() => {
    const iframe = frame.current;
    if (!iframe) return;
    setLoaded(false);
    setProblem(null);
    let cancelled = false;
    let stop: (() => void) | undefined;
    void grantsOf(app.bundleId).then((grants) => {
      if (cancelled) return;
      iframe.allow = frameAllowFor(app.permissions, grants, app.apis);
      stop = launch(iframe, app, { onError: setProblem, onAppLoaded: () => setLoaded(true), onHide: () => setLoaded(false) });
    });
    return () => {
      cancelled = true;
      stop?.();
    };
    // The build it runs: an update starts it over.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app.id, build]);
  const settled = loaded || !!problem;
  useEffect(() => {
    if (settled) return ready(id);
  }, [id, settled]);
  return (
    <div className={appStage}>
      {problem && (
        <div className={`${appLoading} ${errorLine}`} role="alert">
          {problem}
        </div>
      )}
      <iframe ref={frame} referrerPolicy="no-referrer" className={`${appFrame}${loaded && !problem ? " loaded [&.loaded]:visible" : ""}`} title={app.name} />
    </div>
  );
}

/** The room Alto's own buttons take at the bar's end, in px: Apps, and 6 before it. */
const BAR_ROOM = 38;

/** A button with words in the page's toolbar: as tall as its icon buttons, and lit as they are. */
const barWord = "h-7 flex items-center gap-1.5 py-0 pr-2 border-0 rounded-full bg-transparent text-kit-ink text-ui leading-ui font-normal whitespace-nowrap outline-none [transition:background-color_80ms_ease-out] [&:is(:hover,:focus-visible,[aria-expanded='true'],[aria-pressed='true']):not(:disabled)]:bg-(color:--bar-hover) disabled:opacity-60 [&>svg]:flex-none [&>svg]:text-(color:--bar-icon)";

/** The files get a filter past this many. */
const FILTER_FROM = 10;

const why = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * A file-based app's start page: what the app opens on from Home or Apps
 * when none of its files is open. The shell draws it, so apps need nothing. It is over Home's wallpaper, as a new tab's page
 * is, and has a bar over it: at its start the app, whose menu has what can be done with it, and at its end Pin, Download and
 * Fork, New, and Home's Apps. App info, Updates, Tools and New open in panels beside the page (shell/panels/page-panels.tsx).
 * Under it is every file of the app on every host and here as a grid of cards: its home file,
 * the ones opened on this device (newest first) and the rest by name. Picking or making one turns this
 * tab into the file, in its place. Under the pointer a card has Pin and More: Select, Share, Rename, Move to
 * folder and Delete (which asks first), as the Files app does them. A drag over the ground selects the cards it crosses, as on
 * Home; selected cards are moved or deleted together, from the bar that shows
 * then. `onPick`: the page is shown outside a tab (Developer's preview), which gets the
 * file picked instead. An app that draws its own start page (alto.startPage) runs here instead, without a file, unless it
 * has nowhere for one signed out. `drawn`: it is only a picture of the page (shell/tabs/live-tab.tsx), of no tab, whose cards
 * have their files' names in place of the files, which would each run.
 */
export function StartPane({ id, active, side, drawn, onPick }: { id: string; active: boolean; side?: boolean; drawn?: boolean; onPick?: (file: string) => void }) {
  const appId = startAppId(id);
  const [app, setApp] = useState<InstalledApp | null | undefined>(undefined);
  const [own, setOwn] = useState<Own[] | undefined>(undefined);
  const [listError, setListError] = useState<string | null>(null);
  /** The hosts still being asked, once the others' files show. */
  const [waiting, setWaiting] = useState<string[]>([]);
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** It didn't go straight to a new file (below), or that came to nothing: the page is what there is to see. */
  const [stays, setStays] = useState(false);
  const [where, setWhere] = useState<string | undefined>(undefined);
  const [filter, setFilter] = useState("");
  const [relist, setRelist] = useState(0);
  /** The selected files, by address. */
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  /** The More that is open: a file's, or (no file) the selection's Move. */
  const [menu, setMenu] = useState<{ anchor: HTMLElement; file?: Own } | null>(null);
  /** The file Rename's dialog is for (components/rename-dialog.tsx). */
  const [renaming, setRenaming] = useState<Own | null>(null);
  const [folders, setFolders] = useState<{ id: string; path: string }[]>([]);
  /** The files Delete was pressed on: the question it asks first is up. */
  const [deleting, setDeleting] = useState<Own[] | null>(null);
  /** The pinned files (lib/pinned.ts): each stands in the sidebar's Pinned. */
  const pins = usePinned();
  /** The app's own menu, under its name in the bar. */
  const [appMenu, setAppMenu] = useState<HTMLElement | null>(null);
  const add = useAddMenu();
  const account = useAccount();
  const navigate = useNavigate();
  const { state } = useLocation();
  const pane = useRef<HTMLDivElement>(null);
  /** What scrolls: the page, under the bar. */
  const scroller = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const panels = usePagePanels(onPick ? "preview" : "start", pane);
  const infoFiles = useFiles(panels.has("info") || panels.has("tools"));
  const { goFromHere } = useOpenApp((e) => setFailed(why(e)));
  const navOpen = useContext(NavOpen);
  // Signed out, an app that keeps its files on hosts alone has nowhere for one: the page says so, with Sign in, which comes
  // back here.
  const needsAccount = !!app && where === DEVICE && account.status === "signed-out" && keepsFilesOnHosts(app);
  // An app that draws its own page fills the pane, under the header, as an open file does.
  const framed = !!app?.startPage && !needsAccount;
  const tell = useContext(TellPanePanels);
  const sheet = panels.phone && !!panels.open && !framed;
  useLayoutEffect(() => {
    if (active && !side) tell({ taken: framed ? 0 : panels.covers, sheet, frame: framed });
  }, [tell, active, side, framed, panels.covers, sheet]);
  /** The filter is open in the toolbar. */
  const [finding, setFinding] = useState(false);
  const find = (on: boolean) => {
    setFinding(on);
    if (!on) setFilter("");
  };

  useEffect(() => {
    const read = () => void getApp(appId).then((a) => setApp(a ? asQueued(a) : null));
    read();
    return onAppsChanged(read);
  }, [appId]);

  useEffect(() => {
    if (!app || onPick || drawn) return;
    setTabInfo(id, {
      name: app.name,
      icon: app.icon,
      appKey: app.key,
      dev: isDevBuild(app),
      app: { did: app.bundleId, name: app.name },
      title: `${app.name}\nPick a file, or make one`,
    });
  }, [id, app]);

  // A late Store icon changes the record, but the same build still lists the same files.
  const build = app?.bundleHash ?? app;
  const user = account.status === "signed-in" ? account.user.id : account.status;
  useEffect(() => {
    if (!app) return;
    let run = 0;
    const load = () => {
      const mine = ++run;
      // The files on the hosts that answered open while another is asked, and when it doesn't answer; the page says so.
      const show = ({ own: files, missing, loading }: OwnFiles) => {
        if (mine !== run) return;
        // What an earlier list had from a host still being asked stays meanwhile.
        setOwn((now) => [...files, ...(now ?? []).filter((o) => loading.includes(o.file.host))]);
        setWaiting(loading);
        setListError(missing.length ? filesUnread(missing).message : null);
      };
      const place = newPlace(app).then((at) => (mine === run && setWhere(at), at));
      void Promise.all([loadOwnFiles(app, show), place]).then(
        ([all]) => {
          if (mine !== run) return;
          show(all);
          // One that is gone (deleted, or renamed: its address changed) is no longer selected.
          setPicked((now) => new Set(all.own.flatMap((o) => (now.has(o.entry.address) ? [o.entry.address] : []))));
          void ownFolders().then((list) => mine === run && setFolders(list), () => {});
        },
        (e) => mine === run && setListError(why(e)),
      );
    };
    load();
    const offFiles = onLiveFilesChanged(load);
    const offHosts = onHostsChanged(load);
    return () => {
      run++;
      offFiles();
      offHosts();
    };
  }, [app?.id, app?.bundleUrl, build, user, relist]);

  const pin = app ? appPin(app.id) : "";
  /** Whether it has tools for agents, from its build. */
  const serves = useMemo(() => !!app && servesMcp(app), [app]);
  /** Whether its icon is on Home, read as its menu opens. */
  const [onHome, setOnHome] = useState<boolean>();
  useEffect(() => {
    if (appMenu && pin) void isOnHome(pin).then(setOnHome, () => {});
  }, [appMenu, pin]);
  /** Remove, as Home has it: its question first, then the app goes and its page with it. */
  const [removing, setRemoving] = useState<{ title: string; text: string; action: string; answer: (yes: boolean) => void } | null>(null);
  const remove = async () => {
    let yes = false;
    const ask = (question: { title: string; text: string; action: string }) => new Promise<boolean>((answer) => setRemoving({ ...question, answer })).then((said) => (yes = said));
    await removeListed(pin, ask).catch((e: unknown) => yes && setFailed(why(e)));
    if (!yes || onPick) return;
    closeTab(id);
    if (tabAt(window.location.pathname)?.id === id) navigate("/", { replace: true });
  };
  // The home file, then the ones opened here, newest first, then the rest by name.
  const all = useMemo(() => {
    const { recent, all: named } = startLists(own ?? []);
    const opened = (o: Own) => o.entry.openedAt ?? 0;
    return [...new Set([...named.filter((o) => o.file.home), ...recent, ...[...named].sort((a, b) => opened(b) - opened(a))])];
  }, [own]);
  const q = filter.trim().toLowerCase();
  const shown = all.length > FILTER_FROM && q ? all.filter((o) => [o.entry.name, o.entry.folder].some((s) => s.toLowerCase().includes(q))) : all;

  // On its start page, the app is open: it is in the sidebar's Recents (lib/opened-apps.ts), however the page was come to.
  const here = app?.id;
  useEffect(() => {
    if (active && here && !onPick) noteAppOpened(here);
  }, [active, here, onPick]);

  // Each card shows its file itself, small and read-only, as a widget on Home does (files/browser/file-widgets.tsx): only
  // the cards in view or near it, so a long list runs a few frames, not one a file. And only while the page is shown:
  // a start tab is never put to sleep as an app's is (shell/tabs/tabs.ts), so its frames would run for as long as it is open.
  const [near, setNear] = useState<ReadonlySet<string>>(new Set());
  const [previews, setPreviews] = useState<Record<string, WidgetState | undefined>>({});
  const onPreview = useCallback((key: string, state: WidgetState | undefined) => setPreviews((was) => (was[key] === state ? was : { ...was, [key]: state })), []);
  const addresses = shown.map((o) => o.entry.address).join("\n");
  useEffect(() => {
    const root = scroller.current;
    if (!root) return;
    const sees = new IntersectionObserver(
      (entries) =>
        setNear((was) => {
          const now = new Set(was);
          for (const e of entries) {
            const key = e.target.getAttribute(WIDGET_SLOT)!;
            if (e.isIntersecting) now.add(key);
            else now.delete(key);
          }
          return now;
        }),
      { root, rootMargin: "200px" },
    );
    for (const slot of root.querySelectorAll(`[${WIDGET_SLOT}]`)) sees.observe(slot);
    return () => sees.disconnect();
  }, [addresses]);
  const widgets: FileWidget[] = (active ? shown : []).flatMap((o) => {
    const { app: of, liveFile, liveWorker } = o.file;
    if (!near.has(o.entry.address) || o.file.install || !(liveFile || liveWorker)) return [];
    // One never opened here runs on a live file of the frame's own, kept nowhere: showing a file doesn't open it.
    const show = async () => ({ appId: of.id, liveFile: liveFile ?? ({ id: crypto.randomUUID(), app: of.id, did: of.bundleId, kind: "cloud", actor: liveWorker!, from: "file", createdAt: Date.now() } satisfies LiveFile) });
    return [{ key: o.entry.address, size: "small", show }];
  });

  // Shown: the home file has focus, else the first file, so Enter opens it.
  const focused = useRef(false);
  const autoOpened = useRef(false);
  useEffect(() => {
    if (!active || !own || focused.current || busy) return;
    if (pane.current?.contains(document.activeElement) || document.querySelector("dialog[open]")) return;
    focused.current = true;
    (pane.current?.querySelector<HTMLElement>(".start-card[data-home]") ?? pane.current?.querySelector<HTMLElement>(".start-card[data-file]"))?.focus({ preventScroll: true });
  }, [active, own, busy]);

  // Opened with no files yet, on any host, an app whose files start as drafts (drafts.ts) goes straight to a new one.
  // Only for the first list this page gets: deleting the last file here leaves the page as it is.
  useEffect(() => {
    if (!active || onPick || !app || !own || waiting.length || busy || autoOpened.current) return;
    if (needsAccount) return setStays(true);
    autoOpened.current = true;
    // One that isn't file-based is here only for want of an account (files/create.ts newFile): with one, it opens as Home opens it.
    if (!app.extension) return run(async () => (await openApp(app.id)) ?? null, true);
    // Back came to the page: it is what they want to see. `listError`: a host didn't answer, and may have some.
    if (!pickedHere(state) && !own.length && !listError && openMakesFile(app) && (where === CLOUD || where === DEVICE)) run(() => newOf(app), true);
    else setStays(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, onPick, app, own, waiting, busy, needsAccount]);

  const settled = (!app?.startPage || needsAccount) && (stays || !!own?.length || !!listError || app === null);
  useEffect(() => {
    if (settled && !drawn) return ready(id);
  }, [id, settled, drawn]);

  /** This tab becomes the file, where it is (become.ts). `skip`: the page went to it by itself. */
  const show = (file: string, skip?: boolean) => {
    // Signed out meanwhile: this page is what there is.
    if (file === id) return setBusy(false), setStays(true);
    if (onPick) {
      setBusy(false);
      return onPick(file);
    }
    become(id, file, navigate, skip);
    // Its pane is there a moment longer (app-view.tsx LINGER_MS), and is this page again when Back comes in that time.
    setBusy(false);
    panels.only("apps");
  };

  const run = (open: () => Promise<string | null>, skip?: boolean) => {
    setBusy(true);
    setFailed(null);
    open().then(
      (file) => (file ? show(file, skip) : (setBusy(false), setStays(true))),
      (e) => {
        setStays(true);
        setFailed(why(e));
        setBusy(false);
      },
    );
  };

  /** Rename, move, delete or share, as the Files app does them to a file (src/files/library.ts); then the files are listed again. */
  const change = (o: Own, op: "rename" | "move" | "delete" | "share", more: Record<string, unknown> = {}) => changeFile(o.file, op, more);
  const act = (jobs: Promise<unknown>) => {
    setFailed(null);
    void jobs.catch((e: unknown) => setFailed(why(e))).then(() => setRelist((n) => n + 1));
  };
  const chosen = all.filter((o) => picked.has(o.entry.address));
  /** Takes one in, or lets it go. */
  const choose = (address: string) => setPicked((now) => new Set(now.has(address) ? [...now].filter((x) => x !== address) : [...now, address]));
  // As on Home (pages/dashboard.tsx): a mouse drag from the ground selects the cards it crosses, and a click there lets them go.
  const marquee = useMarquee([...picked], (ids) => setPicked(new Set(ids)), () => pane.current!.querySelectorAll<HTMLElement>(".start-item"));
  // Escape lets go of them, and ⌘A selects every one: never from a field, a dialog or a menu.
  const selectable = useRef<string[]>([]);
  selectable.current = shown.map((o) => o.entry.address);
  useEffect(() => {
    if (!active) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.defaultPrevented || document.querySelector("dialog[open], [role=menu]") || (e.target as Element | null)?.closest?.("input, textarea, select, [contenteditable]")) return;
      // Beside another tab, only with the focus in it.
      if (side && !pane.current?.contains(document.activeElement)) return;
      if (e.key === "Escape") setPicked((now) => (now.size ? new Set() : now));
      else if (choosesAll(e) && selectable.current.length) {
        e.preventDefault();
        setPicked(new Set(selectable.current));
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [active, side]);
  /** The selected files, one after another; the first that fails says why. */
  const each = (job: (o: Own) => Promise<unknown>) => act(chosen.reduce((done, o) => done.then(() => job(o)), Promise.resolve<unknown>(undefined)));
  const openOne = (a: InstalledApp) =>
    run(async () => {
      const picked = await pickFiles(a, { multiple: a.multiple === true });
      if (!picked) return null;
      return picked.workspace ?? liveFileForLiveWorker(a, picked.ids[0]);
    });

  // The arrows move through the cards.
  const onKeyDown = (e: KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!step) return;
    const cards = [...(pane.current?.querySelectorAll<HTMLElement>(".start-card") ?? [])];
    const at = cards.indexOf(document.activeElement as HTMLElement);
    if (at < 0) return;
    e.preventDefault();
    cards[Math.min(Math.max(at + step, 0), cards.length - 1)]?.focus();
  };

  /**
   * A file as a card: a tile that shows the file itself, small (its frame is laid over the tile, `widgets`), over its
   * name, where it is and when it was opened here. A file that can't be shown has a page on its tile, with its name
   * as the page's title. Under the pointer, and while its menu is open, it has Pin and More. A press
   * with Shift or ⌘ selects it.
   */
  const card = (a: InstalledApp, o: Own) => {
    const address = o.entry.address;
    const selected = picked.has(address);
    const preview = previews[address];
    const can = !o.file.install && !!(o.file.liveFile || o.file.liveWorker);
    return (
      // A card: a tile with the file as a page on it, over the file's name and where it is. Under the pointer, and
      // while its menu is open, it has Pin and More in the tile's top corner.
      <li key={address} data-id={address} className="start-item relative grid gap-0.5 text-center [&:is(:hover,_:focus-within,_[data-menu])_:is(.start-more,_.start-pin)]:opacity-100" data-selected={selected ? "" : undefined} data-menu={menu?.file === o ? "" : undefined}>
        <button type="button" className="start-card w-full h-auto block p-0 [border:none] rounded-xl [background:none] text-foreground [font-family:inherit] text-[length:inherit] [font-weight:inherit] [font-style:inherit] leading-[inherit] text-center [outline:none] cursor-pointer [button&:disabled]:opacity-60 disabled:cursor-default" data-file="" data-home={o.file.home ? "" : undefined} disabled={busy} aria-label={`Open ${o.entry.name}`} aria-pressed={selected || undefined} onClick={(e) => (chooses(e) ? choose(address) : run(() => openHomeFile(o.file)))}>
          {/* The tile: a soft ground the page stands on, which runs off its bottom edge. Its tone deepens under the
             pointer and for the focused card, the one Enter opens. Selected, it has Home's wash of blue and its thin edge. */}
          <span className="start-sheet relative aspect-[7/5] mb-2 pt-[11%] px-[19%] pb-0 flex overflow-hidden rounded-widget bg-muted [transition:background-color_150ms_ease-out] [.start-item:is(:hover,_:focus-within,_[data-menu])_&]:bg-hover [&.start-sheet]:[.start-item[data-selected]_&]:bg-[color-mix(in_srgb,var(--kit-blue)_14%,transparent)] outline outline-border [.start-item[data-selected]_&]:outline-[color-mix(in_srgb,var(--kit-blue)_30%,transparent)]" {...{ [WIDGET_SLOT]: address }}>
            {can && !drawn && preview !== "failed" && preview !== "still" ? (
              // Until the file shows over it; its shimmer would go on in a page nobody sees.
              active && !preview && <span className="absolute inset-0 grid [&>.skeleton]:h-full"><Skeleton width="100%" radius={0} /></span>
            ) : (
              <>
              {/* The page: the file's name as its title, and its app's icon small under it. */}
              <span className="start-page [--icon:16px] flex-1 min-w-0 flex flex-col items-start gap-2 pt-3 px-3 pb-0 rounded-[var(--radius-md)_var(--radius-md)_0_0] bg-background text-left [transition:translate_250ms_cubic-bezier(0.22,1,0.36,1)] [button.start-card:hover:not(:disabled)_&]:[translate:0_-2px] [&_.icon-tile]:flex-none [&_.icon-tile]:rounded-[24%] motion-reduce:[transition:none]!">
                <span className="start-page-title max-w-full [display:-webkit-box] [-webkit-box-orient:vertical] [-webkit-line-clamp:2] overflow-hidden wrap-anywhere text-[length:15px] leading-[19px] font-book tracking-[-0.01em]"><FileName name={o.entry.name} ext={extOf(o.file)} /></span>
                <AppIcon name={a.name} icon={a.icon} appKey={a.key} />
              </span>
              </>
            )}
            {o.file.draft ? (
              <span className="start-home absolute z-1 top-2 left-2 py-px px-1.5 rounded-full bg-background text-[length:11px] text-muted-foreground">Draft</span>
            ) : (
              o.file.home && <span className="start-home absolute z-1 top-2 left-2 py-px px-1.5 rounded-full bg-background text-[length:11px] text-muted-foreground">Home</span>
            )}
          </span>
        </button>
        {/* Pin, beside More, and shown only with it: a pinned card at rest has nothing on it, as the others. */}
        <PinButton className="start-pin absolute z-1 top-2 right-10 opacity-0 focus-visible:opacity-100 [transition:opacity_150ms_ease-out] no-hover:opacity-100" pinned={pins.includes(o.file.key)} name={o.entry.name} onChange={(on) => setPinned(o.file.key, on)} />
        <IconButton
          className={`start-more [button&]:absolute [button&]:z-1 top-2 [button&]:opacity-0 [button&]:[transition:opacity_150ms_ease-out] right-2 [button&]:bg-background no-hover:[button&]:opacity-100 ${barFocus}`}
          size="sm"
          icon="more-horizontal"
          label={`More for ${o.entry.name}`}
          tip="More"
          aria-haspopup="menu"
          aria-expanded={menu?.file === o}
          onClick={(e) => setMenu(menu?.file === o ? null : { anchor: e.currentTarget, file: o })}
        />
        <span className="start-card-name block py-0 px-1 overflow-hidden text-ellipsis whitespace-nowrap text-ui leading-[20px]"><FileName name={o.entry.name} ext={extOf(o.file)} /></span>
        {/* Where it is, as a small picture (the cloud, this device, another host: its name is the picture's label, and in
           words too for another host, as all of those have one picture), then its folder and when it was opened here. */}
        <span className="start-card-meta flex items-center justify-center gap-1 min-w-0 py-0 px-1 text-caption text-muted-foreground [&_svg]:flex-none">
          {!o.file.draft && (
            <span className="flex-none grid" role="img" aria-label={o.entry.host} title={o.entry.host}>
              <HostIcon host={o.file.host} size={14} />
            </span>
          )}
          <span className="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">
            {[o.file.draft && "Draft", !o.file.draft && o.file.host !== CLOUD && o.file.host !== DEVICE && o.entry.host, !o.file.draft && o.entry.folder, o.entry.shared && "Shared", o.entry.openedAt !== undefined && ago(o.entry.openedAt)].filter(Boolean).join(" · ")}
          </span>
        </span>
      </li>
    );
  };
  /** Where Move to folder can put a file: the top, and each of the person's folders. */
  const places = (pick: (folder: string) => void, at?: string) => (
    <>
      <MenuItem disabled={at === ""} onClick={() => pick("")}>
        Top of your files
      </MenuItem>
      {folders.map((f) => (
        <MenuItem key={f.id} disabled={at === f.path} onClick={() => pick(f.id)}>
          {f.path}
        </MenuItem>
      ))}
    </>
  );

  /** The app's own panels, beside Alto's one. */
  const appPanels: PanelItem[] = !app
    ? []
    : [
        { id: "info", label: "App info", scroll: false, body: <LazyPart><AppInfoPanel app={app} tree={infoFiles} onOpen={(f) => run(() => openHomeFile(f))} /></LazyPart> },
        ...(takesUpdates(app) ? [{ id: "updates", label: "Updates", scroll: false, body: <LazyPart><AppUpdatesPanel app={app} /></LazyPart> } as const] : []),
        ...(serves ? [{ id: "tools", label: "Tools", scroll: false, body: <LazyPart><AppToolsPanel app={app} tree={infoFiles} /></LazyPart> } as const] : []),
        ...(where && !needsAccount
          ? [
              {
                id: "new",
                label: "New file",
                body: <NewFilePanel app={app} hosts={where === DEVICE ? [DEVICE] : [where, ...newHosts().filter((h) => h !== where && (h !== CLOUD || account.status === "signed-in"))]} folders={folders} busy={busy} onMake={(at) => run(() => makeFile(app, at))} />,
              } as const,
            ]
          : []),
      ];

  return (
    // Over the shell's wallpaper and up under the header, as a new tab's page (new-tab-pane.tsx, app-view.tsx .page-pane);
    // beside another tab over one of its own. Outside a tab (Developer's preview) it fills the stage.
    <div ref={pane} className={`${onPick ? "start-inline relative flex-1 min-h-0 bg-background [--header-h:0px] [--nav-room:0px]" : `${appPane}${framed ? "" : " page-pane [&:not(.side)]:bg-transparent"}`} start-pane ${active ? " active [.app-host.active_&.app-pane]:visible" : ""}${side ? " side" : ""}`} data-app-id={id} inert={!active} onKeyDown={onKeyDown}>
      {side && !framed && <Wallpaper still={!active} />}
      {app === null ? (
        <div className={appMessage}>
          <p>This app is no longer here.</p>
          <Link className={ghostButton} to="/" onClick={() => closeTab(id)}>
            Close tab
          </Link>
        </div>
      ) : app && framed ? (
        <OwnStart id={id} app={app} />
      ) : (
        app && (
          <>
          {/* Its bar, in Canvas' and Pages' two groups (packages/ui/src/kit/kit.css .bar). Beside an open panel it moves over with the page; Alto's own (PageBar) stay at the end. */}
          <div
            ref={bar}
            className="absolute top-[calc(var(--header-h)_+_7px)] left-[calc(8px_+_var(--nav-room))] h-8 flex items-center justify-between gap-1.5 pointer-events-none [&>*]:pointer-events-auto motion-safe:[transition:left_300ms_var(--kit-ease),right_300ms_var(--kit-ease)] [.shell:has(.panel-edge[data-sizing=drag])_&]:[transition:none]"
            style={{ right: (panels.taken || (onPick ? 0 : BAR_ROOM)) + 8 }}
          >
            <div className="float-bar relative z-1 flex-initial min-w-0 h-8 flex items-center px-0.5 rounded-full bg-(color:--bar-surface) [box-shadow:var(--bar-shadow)]">
              <button ref={(el) => void Object.assign(panels.buttons.current, { info: el, updates: el, tools: el })} type="button" className={`${barWord} min-w-0 pl-1.5 [--icon:18px]`} aria-label={`${app.name} menu`} aria-haspopup="menu" aria-expanded={!!appMenu} onClick={(e) => setAppMenu(appMenu ? null : e.currentTarget)}>
                <AppIcon name={app.name} icon={app.icon} appKey={app.key} />
                <span className="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">{app.name}</span>
                <Icon name="arrow-down-01" size={14} />
              </button>
            </div>
            <div className="relative z-1 flex-none flex items-center gap-1.5">
              <div className={floatBar}>
                <PinButton className={barFocus} pinned={pins.includes(pin)} name={app.name} onChange={(on) => setPinned(pin, on)} />
              </div>
              {/* An app from a website has no file to save or fork. */}
              {!app.remote && (
                <div role="group" aria-label={`${app.name} itself`} className={floatBar}>
                  <IconButton icon="download-01" label={`Download ${app.name}`} tip="Download" className={barFocus} onClick={() => void downloadApp(app.id).catch((e: unknown) => setFailed(why(e)))} />
                  <IconButton icon="git-fork" label={`Fork ${app.name}`} tip="Fork" className={barFocus} onClick={() => void add.fork(app).catch((e: unknown) => setFailed(why(e)))} />
                </div>
              )}
              <div role="group" aria-label="Files" className={floatBar}>
                {/* The files' filter opens in the bar, and closing it shows them all again. */}
                {all.length > FILTER_FROM && (
                  <>
                    {finding && (
                      <input
                        autoFocus
                        type="text"
                        className="start-filter w-36 max-desk:w-24 h-7 min-w-0 m-0 py-0 px-2 border-0 rounded-full bg-transparent text-kit-ink text-ui outline-none [box-shadow:none] placeholder:text-kit-ink-2"
                        placeholder="Filter files"
                        aria-label="Filter files"
                        value={filter}
                        onChange={(e) => setFilter(e.target.value)}
                        onKeyDown={(e) => {
                          if (!escapes(e)) return;
                          e.preventDefault();
                          find(false);
                        }}
                      />
                    )}
                    <IconButton icon={finding ? "cancel-01" : "search-01"} label={finding ? "Stop filtering" : "Filter files"} tip={finding ? "Close" : "Filter"} className={barFocus} onClick={() => find(!finding)} />
                  </>
                )}
                {/* Its place is kept till it is known where new files go. */}
                <button
                  ref={(el) => void (panels.buttons.current.new = el)}
                  type="button"
                  className={`${barWord} pl-2 max-desk:px-1.5 ${where ? "" : "invisible"}`}
                  aria-label={needsAccount ? undefined : "New file"}
                  aria-pressed={needsAccount ? undefined : panels.open === "new"}
                  onClick={(e) => (needsAccount ? signIn(`/apps/${id}`) : panels.press("new", e.detail))}
                >
                  <Icon name={needsAccount ? "user" : "add-01"} />
                  <span className="max-desk:hidden">{needsAccount ? "Sign in" : "New"}</span>
                </button>
              </div>
            </div>
          </div>
          {!onPick && <PageBar panels={panels} />}
          {appMenu && (
            <Menu label={app.name} anchor={appMenu} align="start" onClose={() => setAppMenu(null)}>
              <MenuItem icon="information-circle" onClick={() => panels.show("info")}>
                App info
              </MenuItem>
              {takesUpdates(app) && (
                <MenuItem icon="refresh" onClick={() => panels.show("updates")}>
                  Updates
                </MenuItem>
              )}
              {serves && (
                <MenuItem icon="wrench-01" onClick={() => panels.show("tools")}>
                  Tools
                </MenuItem>
              )}
              {/* The files on hosts, in the shell's dialog, where several open together for an app that takes them. */}
              {where && where !== DEVICE && (
                <MenuItem icon="folder-open" disabled={busy} onClick={() => openOne(app)}>
                  Open…
                </MenuItem>
              )}
              {onHome !== undefined && (
                <MenuItem icon={onHome ? "view-off" : "home-01"} onClick={() => void appOnHome(pin, !onHome).catch((e: unknown) => setFailed(why(e)))}>
                  {onHome ? "Hide from Home" : "Show on Home"}
                </MenuItem>
              )}
              <MenuSeparator />
              <MenuItem icon="delete-02" danger onClick={() => void remove()}>
                Remove
              </MenuItem>
            </Menu>
          )}
          {removing && (
            <ConfirmDialog
              title={removing.title}
              text={removing.text}
              action={removing.action}
              onClose={() => (removing.answer(false), setRemoving(null))}
              onConfirm={() => (removing.answer(true), setRemoving(null))}
            />
          )}
          {marquee.rect && <div className={marqueeBand} style={marquee.rect} aria-hidden />}
          <div
            ref={scroller}
            onPointerDown={(e) => {
              // The ground: not a card or another control, nor its scrollbar, nor a menu or a dialog the page has up.
              const at = e.target as Element;
              if (!e.currentTarget.contains(at) || at.closest("button, a, input, dialog, [role=menu], .select-bar") || e.clientX >= e.currentTarget.getBoundingClientRect().left + e.currentTarget.clientWidth) return;
              marquee.onPointerDown(e);
            }}
            className="absolute inset-0 overflow-y-auto [overscroll-behavior:contain] pt-[var(--header-h)] motion-safe:[transition:right_300ms_var(--kit-ease)] [.shell:has(.panel-edge[data-sizing=drag])_&]:[transition:none]" style={{ right: panels.taken }}>
          <div className="start @container relative w-full max-w-220 my-0 mx-auto pt-14 px-4 pb-[calc(var(--corner-room)_+_var(--safe-bottom))]" aria-label={app.name} role="region">
            {failed && (
              <p className={`${errorLine} start-error text-ui [&_p]:my-2 [&_p]:mx-0`} role="alert">
                {failed}
              </p>
            )}
            {listError && (
              <div className="start-error text-ui [&_p]:my-2 [&_p]:mx-0" role="alert">
                <p className={errorLine}>{own?.length ? "Some files aren't here: " : "Couldn't list the files: "}
                  {listError}</p>
                <button type="button" className={ghostButton} onClick={() => (askHostsAgain(), setRelist((n) => n + 1))}>
                  Try again
                </button>
              </div>
            )}
            {own && waiting.length > 0 && (
              <p className="start-waiting mt-6 mx-0 mb-0 text-ui text-muted-foreground" role="status">
                Loading files on {new Intl.ListFormat("en").format(waiting.map(hostInSentence))}…
              </p>
            )}
            {!own ? (
              !listError && (
              // The files' cards, on their way.
              <SkeletonWait label="Loading files" className="start-section mt-6 [&_h2]:m-0 [&_h2]:text-caption [&_h2]:font-book [&_h2]:text-muted-foreground [&>h2]:mb-1.5">
                {/* The files, as cards side by side: as many as fit, two across on a phone. */}
                <ul className="start-grid list-none m-0 p-0 grid grid-cols-[repeat(auto-fill,minmax(168px,1fr))] gap-[24px_16px] start-skeleton [&>li]:grid [&>li]:justify-items-center [&>li]:gap-2 [&>li>.skeleton:first-child]:h-auto [&>li>.skeleton:first-child]:aspect-[7/5]">
                  {[88, 64, 104, 72].map((w) => (
                    <li key={w}>
                      <Skeleton width="100%" radius="var(--radius-xl)" />
                      <Skeleton width={w} />
                      <Skeleton width={w * 0.7} />
                    </li>
                  ))}
                </ul>
              </SkeletonWait>
              )
            ) : (
              <section className="start-section mt-6 [&_h2]:m-0 [&_h2]:text-caption [&_h2]:font-book [&_h2]:text-muted-foreground [&>h2]:mb-1.5" aria-labelledby={`${id}-all`}>
                <h2 id={`${id}-all`} hidden={!all.length}>Files</h2>
                <ul className="start-grid list-none m-0 p-0 grid grid-cols-[repeat(auto-fill,minmax(168px,1fr))] gap-[24px_16px]" aria-label="Files">
                  {shown.map((o) => card(app, o))}
                </ul>
                <FileWidgets widgets={widgets} paused={false} onState={onPreview} />
                {(needsAccount || (shown.length === 0 && !waiting.length)) && (
                  <div className={alone}>
                    <p>{needsAccount ? accountNeeded(app) : all.length ? "Nothing matches." : "No files yet."}</p>
                    {!all.length && <Button onClick={() => (needsAccount ? signIn(`/apps/${id}`) : panels.show("new"))}>{needsAccount ? "Sign in" : "New"}</Button>}
                  </div>
                )}
                {chosen.length > 0 && !marquee.rect && (
                  // The selection's bar, as Home's is (shell/home/select-bar.tsx): over the picked cards, how many, a
                  // hairline, and what happens to them together.
                  <SelectBar under={() => bar.current} ids={chosen.map((o) => o.entry.address)} find={(address) => pane.current?.querySelector(`[${WIDGET_SLOT}="${CSS.escape(address)}"]`) ?? null}>
                    <span className={selectCount} role="status">
                      {chosen.length} selected
                    </span>
                    <span className={selectLine} />
                    <button type="button" className={selectAct} aria-label="Move" aria-haspopup="menu" onClick={(e) => setMenu(menu && !menu.file ? null : { anchor: e.currentTarget })}>
                      <Icon name="folder-01" />
                      <span>Move</span>
                    </button>
                    <IconButton label="Delete" tip="Delete" icon="delete-02" className="danger" onClick={() => setDeleting(chosen)} />
                    <span className={selectLine} />
                    <IconButton label="Deselect" tip="Deselect" icon="cancel-01" onClick={() => setPicked(new Set())} />
                  </SelectBar>
                )}
                {renaming && (
                  <LazyPart onFail={() => setRenaming(null)}>
                    <RenameDialog name={renaming.entry.name} onClose={() => setRenaming(null)} onRename={(name) => act(change(renaming, "rename", { name }))} />
                  </LazyPart>
                )}
                {menu?.file && (
                  <Menu label={menu.file.entry.name} anchor={menu.anchor} align="end" onClose={() => setMenu(null)}>
                    {menu.file.file.draft && menu.file.file.liveWorker && (
                      <MenuItem
                        icon="folder-01"
                        onClick={() => {
                          const target = menu.file!;
                          act(saveFile(app, target.file.liveWorker!, { name: target.entry.name !== "Untitled" ? savedName(target.file) : app.name }));
                        }}
                      >
                        Save to Drive…
                      </MenuItem>
                    )}
                    <MenuItem icon={picked.has(menu.file.entry.address) ? "cancel-01" : "cursor-02"} onClick={() => choose(menu.file!.entry.address)}>
                      {picked.has(menu.file.entry.address) ? "Deselect" : "Select"}
                    </MenuItem>
                    <MenuItem icon="share-03" onClick={() => act(change(menu.file!, "share"))}>
                      Share
                    </MenuItem>
                    {canRename(menu.file.file) && (
                      <MenuItem icon="pencil-edit-02" onClick={() => setRenaming(menu.file!)}>
                        Rename
                      </MenuItem>
                    )}
                    <MenuSub icon="folder-01" label="Move to folder">
                      {places((folder) => act(change(menu.file!, "move", { folder })), menu.file.file.draft ? undefined : menu.file.entry.folder)}
                    </MenuSub>
                    <MenuSeparator />
                    <MenuItem icon="delete-02" danger onClick={() => setDeleting([menu.file!])}>
                      Delete
                    </MenuItem>
                  </Menu>
                )}
                {deleting && (
                  <ConfirmDialog
                    {...deleteAsk(deleting.map((o) => o.file))}
                    busy="Deleting…"
                    onClose={() => setDeleting(null)}
                    onConfirm={() =>
                      deleting
                        .reduce((done, o) => done.then(() => change(o, "delete", deleteGuards(o.file))), Promise.resolve<unknown>(undefined))
                        .catch((e: unknown) => setFailed(why(e)))
                        .then(() => {
                          setDeleting(null);
                          setRelist((n) => n + 1);
                        })
                    }
                  />
                )}
                {menu && !menu.file && (
                  <Menu label="Move to folder" anchor={menu.anchor} onClose={() => setMenu(null)}>
                    {places((folder) => each((o) => change(o, "move", { folder })))}
                  </Menu>
                )}
              </section>
            )}
          </div>
          </div>
          {!onPick && (
            <AccountButton className="absolute z-1 left-4 bottom-[calc(14px_+_var(--safe-bottom))]" away={navOpen} onHome={false} />
          )}
          {onPick ? <PanelCard panels={panels} items={appPanels} /> : <PagePanels panels={panels} own={appPanels} open={(what) => void what().then(goFromHere(), (e) => setFailed(why(e)))} />}
          </>
        )
      )}
    </div>
  );
}
