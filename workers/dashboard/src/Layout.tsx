import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type MouseEvent } from "react";
import { TabName } from "./components/FileName";
import { TabSelection, useTabSlide } from "./components/Tabs";
import { useReorder } from "./components/useReorder";
import { NavLink, Outlet, useLocation, useNavigate, useNavigationType } from "react-router";
import { AppIcon } from "./components/AppIcon";
import { Icon } from "./components/Icon";
import { IconButton } from "./components/Button";
import { ErrorBoundary, GONE, IfGone, LazyPart, errorText } from "./components/ErrorBoundary";
import { DropToInstall } from "./apps/install/DropToInstall";
import { InstallLink } from "./apps/install/InstallLink";
import { AllowSheet, DbatBroker, useAllowWanted } from "./lib/dbat";
import { serviceWorkers } from "../../sandbox/src/service-worker";
import { signInProblem } from "./account/sign-in/sign-in-problem";
import { closeTab, getTabInfo, getTabs, openTab, reorderTabs, setTabInfo, setTabPath, useIsAwake, useTabBadge, useTabInfo, useTabInfoVersion, useTabs } from "./shell/tabs/tabs";
import { closeSide, isWide, openDraftBeside, openFromApp, pruneSide, setMain, sideId, useWindows } from "./shell/windows/windows";
import { appManifest } from "./lib/hosted";
import { BesidePageContext, CustomizeSlot, HomeBar, TellPanePanels, roomOf, usePagePanels, type PanePanels } from "./shell/panels/PagePanels";
import { Menu, MenuItem, loadMenus } from "./components/Menu";
import { AgentDots } from "alto-ui/kit/agent-dots";
import { Tooltip } from "./components/Tooltip";
import { TabMenu, showAgent } from "./shell/tabs/TabMenu";
import { TabIcon, tabHref, useCloseTab } from "./shell/tabs/TabParts";
import { AllTabs, type AllTabsHandle } from "./shell/tabs/AllTabs";
import { useLeftPages } from "./shell/tabs/LiveTab";
import { PEEK_OUT_MS, TabPreview, type Peek } from "./shell/tabs/TabPreview";
import { AgentDots as AgentMark } from "./agents/assistant/AgentDots";
import { PinnedAgents } from "./agents/sessions/PinnedAgents";
import { useFileAgents, useTabFile } from "./agents/sessions/file-agents";
import { AssistantButton, ChatPanel, useSidebar } from "./shell/sidebar/Sidebar";
import { HistoryButtons } from "./shell/header/HistoryButtons";
import { NavOpen, NavPanel, NavToggle, useNavSidebar } from "./shell/sidebar/NavSidebar";
import { askName, assistantNow, isAssistantKey, pickedApp, toggleChat, useAssistant } from "./agents/assistant/assistant";
import { Wallpaper } from "./shell/home/Wallpaper";
import { AccountButton } from "./shell/header/HeaderMenus";
import { TipsBar } from "./components/Help";
import { SkeletonWait } from "./components/SkeletonReveal";
import { AddMenu, useNewApp } from "./apps/NewApp";
import { OPEN_FORK, OPEN_LIVE_FILE, OPEN_NEW_APP, OPEN_QUICK, OPEN_SHARE, type ForkAsk, type ShareAsk } from "./runtime/sandbox/sandbox";
import { NoticesCorner } from "./shell/notices/Notices";
import { OPEN_SETTINGS, SETTINGS_KEY, openSettings } from "./shell/settings/open";
import type { SettingsPane } from "./shell/settings/panes";
import { OPEN_AGENT_SESSION } from "./agents/sessions/agent-start";
import { OPEN_DRAFT, type DraftShown } from "./shell/shell-actions";
import { anyPrompt, onAnyPrompt } from "./lib/prompt-kinds";
import { glassParts, onThemeChanged, panelsFloat, sidebarFloats, toggleTheme, topBarHides } from "./lib/theme";
import { useTopBarCanHide } from "./shell/header/top-bar";
import { usePeek } from "alto-ui/kit/peek";
import { onThisMac, useTitleBar, windowBar } from "./lib/alto-desktop";
import { currentPick, onPicks } from "./files/picker/picker";
import { saveTab } from "./files/drafts/drafts";
import { Said } from "./shell/panels/Said";
import { useShortcut } from "./lib/use-shortcut";
import { useKept } from "./platform/storage/use-kept";
import { MORE_VIEWS, OPEN_MORE, openMore, type MoreView } from "./shell/panels/more";
import { HOME_TAB_ID, LIBRARY_PATH, NEW_TAB_ID, PAGE_TABS, STORE_ID, STORE_PATH, isBuiltinId, isDraftId, isPageId, isPagePane, pageTabAt } from "./shell/tabs/tab-ids";
import { accountNow, guestOf, useAccount } from "./lib/cloud";
import { useBrought } from "./lib/brought";
import { EXPLORE_ENTRY, isBrowseApp, isExploreApp } from "./lib/public-apps";
import { storeRole, useStorePlace } from "./lib/store-role";
import { AppHost, markOpened } from "./pages/AppView";
import { activeAppId } from "./shell/tabs/navigation/addresses";
import { useGoHome } from "./shell/home/use-go-home";
import { withParam } from "./shell/tabs/navigation/location";
import { abandonOpenings, cancelPreload, hover, openAt, preload, unhover } from "./lib/opening";
import { going, pageShown } from "./platform/telemetry/timing-watch";
import { barInPanel, floatBar, glass, appMessage, pageWait } from "./components/looks";

const appTabName = "app-tab-name overflow-hidden text-ellipsis whitespace-nowrap [.app-tab.has-error_&]:text-danger";

/** Only where somebody signed in with drafts here that they haven't said a word about: its code comes then. */
const GuestDrafts = lazy(() => import("./files/drafts/GuestDrafts").then((m) => ({ default: m.GuestDrafts })));
function DraftsLeft() {
  const account = useAccount();
  return account.status === "signed-in" && account.guest ? <GuestDrafts /> : null;
}
const DraftBeside = lazy(() => import("./pages/DraftBeside").then((m) => ({ default: m.DraftBeside })));
const StoreInfo = lazy(() => import("./apps/catalog/StoreInfo").then((m) => ({ default: m.StoreInfo })));
const FilePicker = lazy(() => import("./files/picker/FilePicker").then((m) => ({ default: m.FilePicker })));
const ShareSheet = lazy(() => import("./files/sharing/ShareSheet").then((m) => ({ default: m.ShareSheet })));
const SignInProblem = lazy(() => import("./account/sign-in/SignInProblem").then((m) => ({ default: m.SignInProblem })));
const PermissionPrompts = lazy(() => import("./runtime/permissions/PermissionPrompts").then((m) => ({ default: m.PermissionPrompts })));
const VoiceNotice = lazy(() => import("./components/VoiceNotice").then((m) => ({ default: m.VoiceNotice })));
const AgentBridge = lazy(() => import("./agents/tools/AgentBridge").then((m) => ({ default: m.AgentBridge })));
const loadQuickOpen = () => import("./shell/search/QuickOpen");
const QuickOpen = lazy(() => loadQuickOpen().then((m) => ({ default: m.QuickOpen })));
const loadMore = () => import("./shell/panels/MorePanel");
const MorePanel = lazy(() => loadMore().then((m) => ({ default: m.MorePanel })));
const AccountsDialog = lazy(() => import("./account/identity/Accounts").then((m) => ({ default: m.AccountsDialog })));
const SettingsDialog = lazy(() => import("./shell/settings/Settings").then((m) => ({ default: m.SettingsDialog })));

/**
 * The pane an address opens Settings at, over Home. Settings has no page, but sign-ins still come back to these: a
 * provider's to /settings/<provider>, a host's and the cloud's to /accounts.
 */
function paneAt(pathname: string): SettingsPane | undefined {
  const path = pathname.replace(/\/+$/, "");
  if (path === "/accounts") return "accounts";
  if (path === "/settings") return "ai";
  if (path.startsWith("/settings/")) return "connections";
  return undefined;
}

/** New tab's keys: ⌥T, since ⌘T is the browser's own in a browser tab; where a window lets ⌘T through (an installed Alto's), it too. */
const NEW_TAB_KEY = "alt+t mod+t";
const ALL_TABS_KEY = "alt+shift+t";

/** Countermelody opens a file in a web view under a bar of its own, and names itself in the user agent (apps/ios-chat FileView): the shell draws no header there, nor its sidebar, whose toggle is in it. */
const NATIVE_BAR = /\bAltoAgents\//.test(navigator.userAgent);

/** The room the sidebar's toggle, Back and Forward take on the page while the header is put away, in px: the three, and 6 after them. */
const NAV_ROOM = 98;

/** The least a page keeps beside More: with less, More lies over it. */
const PAGE_LEAST = 320;

/** Whether the window is `px` wide or more. */
function useWindowOf(px: number) {
  const query = useMemo(() => matchMedia(`(min-width: ${px}px)`), [px]);
  const watch = useCallback((changed: () => void) => (query.addEventListener("change", changed), () => query.removeEventListener("change", changed)), [query]);
  return useSyncExternalStore(watch, () => query.matches);
}

/** The draft whose page the route is (pages/Dev.tsx), if any: what is in front there. */
const draftAt = (pathname: string) => /^\/dev\/(dev-[^/]+)/.exec(pathname)?.[1];

export function Layout() {
  const location = useLocation();
  const navigationType = useNavigationType();
  const navigate = useNavigate();
  const inApp = Boolean(activeAppId(location.pathname));
  // Alto Desktop's own part is over this tab (pages/Agents.tsx), the corner Alto's face is in too: it is in the header there.
  const thisMac = onThisMac(location.pathname);
  // Home is the page, or behind Settings at one of its addresses: its wallpaper is behind the page.
  const onHome = location.pathname.replace(/\/+$/, "") === "" || paneAt(location.pathname) !== undefined;
  // The windows (src/shell/windows/windows.ts): the route is the main window; on a wide
  // screen, a file an app opened shows beside it.
  const windows = useWindows();
  const tabs = useTabs();
  const active = activeAppId(location.pathname);
  // The sidebar is the person's assistant, which its face opens, in the corner of the shell's pages.
  const assistant = useAssistant();
  const sidebar = useSidebar();
  const picked = pickedApp(assistant);
  const phoneNow = useRef(sidebar.phone);
  phoneNow.current = sidebar.phone;
  const dockNow = useRef(sidebar.dock);
  dockNow.current = sidebar.dock;
  // Alto's own sidebar, in a panel under the header at the window's start: where to go (NavSidebar.tsx).
  const nav = useNavSidebar(sidebar.phone, NATIVE_BAR);
  /** The assistant's button in the corner, whoever it is. */
  const face = { className: "p-0 border-0 outline-none", "aria-expanded": sidebar.popup, onClick: sidebar.toggle };
  const clear = useSyncExternalStore(onThemeChanged, glassParts);
  const [wide, setWide] = useState(isWide);
  useEffect(() => {
    const resize = () => setWide(isWide());
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  const kept = sideId(windows);
  const side = wide && active && kept && kept !== active && tabs.includes(kept) ? kept : undefined;
  // A draft the assistant made, beside the assistant's own tab and no other (pages/DraftBeside.tsx), on any screen.
  const activeDid = useTabInfo(active ?? "")?.app?.did;
  const draftBeside = active && kept && isDraftId(kept) && assistant && activeDid === assistant.did ? kept : undefined;
  /** On a narrow screen, whether it is over the conversation, which shows first, also after a reload. */
  const [draftOver, setDraftOver] = useState(false);
  // The file the side window shows was opened too (a preload behind what shows isn't).
  useEffect(() => {
    if (side) markOpened(side);
  }, [side]);
  // A link that names a side window (?side=<id>) opens its file's tab.
  useEffect(() => {
    const linked = new URLSearchParams(window.location.search).get("side");
    if (linked && !isDraftId(linked)) openTab(linked);
  }, []);
  useEffect(() => setMain(location.pathname), [location.pathname]);
  // A page of the shell that opens as a tab (shell/tabs/tab-ids.ts PAGE_TABS) has its tab in the strip while the person is on
  // it, however they came, and the tab remembers where in the page they were. Explore is a page only while no app that is
  // here has the store's role: that app opens in a tab of its own, in this one's place (pages/StoreOpen.tsx). While
  // everyone's is the app, there is no tab until it is known who has it.
  const storeName = useStorePlace().name;
  const store = storeRole.use();
  const storeIsApp = (store === undefined && !!EXPLORE_ENTRY) || !!store?.app;
  const pageTab = pageTabAt(location.pathname);
  const nameOfPage = (id: string | undefined) => (id === "page-explore" ? storeName : id === "page-agents" ? "Agents" : undefined);
  const pageName = nameOfPage(pageTab);
  const pageAt = location.pathname + location.search;
  useEffect(() => {
    if (!pageTab || !pageName || (pageTab === "page-explore" && storeIsApp)) return;
    openTab(pageTab);
    setTabPath(pageTab, pageAt);
  }, [pageTab, pageName, pageAt, storeIsApp]);
  useEffect(() => setTabInfo(HOME_TAB_ID, { name: "Home", appKey: HOME_TAB_ID, title: "Home" }), []);
  // Each of those tabs says its page's name, also one kept from an earlier visit, which no page is open to say it for.
  useEffect(() => {
    for (const id of tabs) {
      const name = nameOfPage(id);
      if (name && getTabInfo(id)?.name !== name) setTabInfo(id, { name, appKey: id, title: name });
    }
  });
  // The person went elsewhere (another tab, a page) while a file was opening behind: it doesn't open over them.
  const where = active ?? location.pathname;
  useEffect(() => abandonOpenings(), [where]);
  // The side window's file opened in the main window: it moved there.
  useEffect(() => {
    if (kept && kept === active) closeSide();
  }, [kept, active]);
  // A closed tab leaves the side window's stack.
  useEffect(() => pruneSide((id) => isDraftId(id) || getTabs().includes(id)), [tabs]);
  // The URL names the side window's screen, so a link or a reload shows both.
  useEffect(() => {
    const beside = side ?? draftBeside;
    if ((new URLSearchParams(location.search).get("side") ?? undefined) === beside) return;
    // The app's own params stay as they were (src/shell/tabs/navigation/location.ts).
    navigate({ pathname: location.pathname, search: withParam(location.search, "side", beside), hash: location.hash }, { replace: true });
  }, [side, draftBeside, location.pathname, location.search, location.hash, navigate]);
  // An app opened another file (alto.newLiveFile(), alto.files.openInApp(), a
  // page's new window): beside it on a wide screen, else in its place, where
  // back returns to the app that asked.
  useEffect(() => {
    const open = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      // Browse opens the store by its id, as when it was a tab, and Alto's pages by their tabs'.
      if (id === STORE_ID) return void navigate(STORE_PATH);
      if (id === HOME_TAB_ID) return void navigate("/");
      if (Object.hasOwn(PAGE_TABS, id)) return void navigate(PAGE_TABS[id]!);
      if (id === NEW_TAB_ID) return openTab(id), void navigate(`/apps/${id}`);
      const from = activeAppId(window.location.pathname);
      if (openFromApp(id, { wide: isWide(), from })) return void openTab(id);
      openAt({ id }, navigate);
    };
    window.addEventListener(OPEN_LIVE_FILE, open);
    // The shell's own ways in (its menu, the "Set up AI" prompt), or an app's alto.openSettings().
    const settings = (e: Event) => {
      const { pane, setting } = (e as CustomEvent<{ pane: SettingsPane; setting?: string }>).detail;
      setSetting(setting);
      setSettings(pane);
    };
    window.addEventListener(OPEN_SETTINGS, settings);
    // Home's or the Files app's "Share…" (with the file's title), or an app's alto.share(id); with no liveWorker, a file still on this device.
    const share = (e: Event) => setShare((e as CustomEvent<ShareAsk>).detail);
    window.addEventListener(OPEN_SHARE, share);
    // An app's alto.agents.show: that session's page in Agents.
    const agent = (e: Event) => navigate(`/agents/${encodeURIComponent((e as CustomEvent<string>).detail)}`);
    window.addEventListener(OPEN_AGENT_SESSION, agent);
    // An app's alto.drafts: beside the assistant, where its tab is the one in front and the conversation goes on (a narrow
    // screen stays on the conversation while the app is being made). From anywhere else, that draft's page.
    const draft = (e: Event) => {
      const { id, by, made } = (e as CustomEvent<DraftShown>).detail;
      const front = activeAppId(window.location.pathname);
      if (assistantNow()?.did === by && front && getTabInfo(front)?.app?.did === by) {
        setDraftOver(!made);
        return openDraftBeside(id);
      }
      navigate(`/dev/${encodeURIComponent(id)}`);
      // The assistant's own: its panel is beside it, where the conversation goes on. A phone has no beside.
      if (assistantNow()?.did === by && !phoneNow.current) dockNow.current();
    };
    window.addEventListener(OPEN_DRAFT, draft);
    return () => {
      window.removeEventListener(OPEN_AGENT_SESSION, agent);
      window.removeEventListener(OPEN_DRAFT, draft);
      window.removeEventListener(OPEN_LIVE_FILE, open);
      window.removeEventListener(OPEN_SETTINGS, settings);
      window.removeEventListener(OPEN_SHARE, share);
    };
  }, [navigate]);
  // A tap on a pushed notice while Alto is open (src/sw.js): what it opens, opens here.
  useEffect(() => {
    const sw = serviceWorkers();
    if (!sw) return;
    const open = (e: MessageEvent<{ type?: unknown; path?: unknown }>) => {
      if (e.data?.type === "alto:open" && typeof e.data.path === "string" && /^\/(?![/\\])/.test(e.data.path)) navigate(e.data.path);
    };
    sw.addEventListener("message", open);
    return () => sw.removeEventListener("message", open);
  }, [navigate]);
  const add = useNewApp();
  // New › App in Browse.
  useEffect(() => {
    window.addEventListener(OPEN_NEW_APP, add.start);
    return () => window.removeEventListener(OPEN_NEW_APP, add.start);
  }, [add.start]);
  // Fork in Browse.
  useEffect(() => {
    const fork = (e: Event) => {
      const { app, answer } = (e as CustomEvent<ForkAsk>).detail;
      answer(add.fork(app));
    };
    window.addEventListener(OPEN_FORK, fork);
    return () => window.removeEventListener(OPEN_FORK, fork);
  }, [add.fork]);
  const [share, setShare] = useState<ShareAsk | null>(null);
  // ⌘K or Ctrl+K: Search, and again to close it; not over another sheet. Only keys the shell's own page gets: one
  // pressed in an app's frame is the app's, and never reaches here.
  const [finding, setFinding] = useState(false);
  /** It is there, its code loaded: until then the page stays in reach. */
  const [findingOver, setFindingOver] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key !== "k" && e.key !== "K") || !(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.defaultPrevented) return;
      e.preventDefault();
      if (!document.querySelector("dialog:modal")) setFinding((was) => !was);
    };
    // Developer's gooey plus.
    const asked = () => setFinding(true);
    document.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_QUICK, asked);
    return () => {
      document.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_QUICK, asked);
    };
  }, []);
  const closeFinding = useCallback(() => setFinding(false), []);
  // Going anywhere puts it away.
  useEffect(closeFinding, [location.key, closeFinding]);
  // ⌘. or Ctrl+.: the assistant's panel, and again to close it. One pressed in an app that does nothing with it comes from
  // its frame (sandbox.ts alto:assistant-key). Until it is known who the assistant is, the key is the browser's.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isAssistantKey(e) || e.defaultPrevented || !assistantNow() || document.querySelector("dialog:modal")) return;
      e.preventDefault();
      if (!e.repeat) toggleChat();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  // ⌘S or Ctrl+S while focus is in the shell over an open app tab: Save for its file (files/drafts/drafts.ts). One pressed in the
  // app comes from its frame (sandbox.ts alto:save-key).
  useEffect(() => {
    const onSaveKey = (e: KeyboardEvent) => {
      if ((e.key !== "s" && e.key !== "S") || !(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.defaultPrevented) return;
      const tab = activeAppId(window.location.pathname);
      if (!tab) return;
      // Over a dialog (Save itself) and a start page too: never the browser's own "Save page".
      e.preventDefault();
      if (!e.repeat && !isBuiltinId(tab) && !document.querySelector("dialog:modal")) void saveTab(tab);
    };
    document.addEventListener("keydown", onSaveKey);
    return () => document.removeEventListener("keydown", onSaveKey);
  }, []);
  // D: the other theme, light or dark. Not with a modifier, held down, or while typing. Only keys the shell's own page
  // gets: one pressed in an app's frame is the app's.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key !== "d" && e.key !== "D") || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.repeat || e.defaultPrevented) return;
      const at = e.target instanceof Element ? e.target : null;
      if (at?.closest("input, textarea, select, [contenteditable]")) return;
      toggleTheme();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  const [settings, setSettings] = useState<SettingsPane | null>(null);
  // The setting Search opened it at, brought into view as it opens.
  const [setting, setSetting] = useState<string>();
  useEffect(() => {
    const pane = paneAt(location.pathname);
    if (pane) setSettings(pane);
  }, [location.pathname]);
  // Closed at one of its addresses: Home is what shows, so that is where the tab is.
  const closeSettings = () => {
    setSettings(null);
    setSetting(undefined);
    if (paneAt(window.location.pathname)) navigate("/", { replace: true });
  };
  // A host's Allow sheet (back from Add account's connect) needs its tap: Settings steps aside, and comes back after.
  const allowWanted = useAllowWanted();
  const picking = Boolean(useSyncExternalStore(onPicks, currentPick, currentPick));
  const prompting = useSyncExternalStore(onAnyPrompt, anyPrompt, anyPrompt);
  const [voiceShown, setVoiceShown] = useState(false);
  const [bridgeReady, setBridgeReady] = useState(false);
  // The menus' code and Search's, once the shell is up and idle, so the first opens at once (components/Menu.tsx, QuickOpen.tsx).
  useEffect(() => {
    const load = () => {
      void loadMenus().catch(() => {});
      void loadQuickOpen().catch(() => {});
      void loadMore().catch(() => {});
    };
    if (typeof requestIdleCallback === "function") requestIdleCallback(load, { timeout: 4000 });
    else setTimeout(load, 1500);
  }, []);
  useEffect(() => {
    setBridgeReady(true);
    const show = () => setVoiceShown(true);
    window.addEventListener("alto:voice-notice", show, { once: true });
    return () => window.removeEventListener("alto:voice-notice", show);
  }, []);
  // All tabs (shell/tabs/AllTabs.tsx): put away as another tab or page comes to the front, but not as one takes the place of a tab closed there.
  const [allTabs, setAllTabs] = useState(false);
  const allOpen = useMemo(() => [HOME_TAB_ID, ...tabs], [tabs]);
  const zoom = useRef<AllTabsHandle>(null);
  const staying = useRef(false);
  const main = useRef<HTMLElement>(null);
  useLeftPages(main);
  const front = active ?? pageTab ?? location.pathname;
  // Going to what is in front already counts too (a pick in Search); the URL put right in its place doesn't.
  const went = useRef(location.key);
  if (navigationType !== "REPLACE") went.current = location.key;
  useLayoutEffect(() => {
    if (staying.current) staying.current = false;
    else setAllTabs(false);
  }, [front, went.current]);
  // As the window's title bar the header is 40px, as high as the browser's and macOS's own, so what is in it is level with the window's buttons.
  const titleBar = useTitleBar();
  // Put away (Customize), it is out over the window's top, and slides in over the page while the pointer rests there, a key is in it, or all tabs are open.
  const canHide = useTopBarCanHide();
  const barHides = useSyncExternalStore(onThemeChanged, topBarHides) && canHide;
  const { peek: barPeek, onRest: onTop } = usePeek(barHides, ".header, .top-edge, .nav-bar");
  // While it is in, the frames let the pointer through (below): over an app's, the page isn't told that it left the bar.
  const barOut = barHides && barPeek !== "in" && !allTabs;
  const barH = NATIVE_BAR ? "0px" : titleBar ? "40px" : "calc(43px + var(--safe-top))";
  const headerGlass = clear.header;
  const sidebarFloating = useSyncExternalStore(onThemeChanged, sidebarFloats);
  // More's panel (shell/panels/MorePanel.tsx), before the docked chat, which its menu opens: it is there again after a reload, but on a phone, where it is a sheet, it never comes up by itself.
  const [more, setMore] = useKept<{ open: boolean; view: MoreView }>("alto:more", { open: false, view: "tabs" });
  const [moreWidth, setMoreWidth] = useKept("alto:more-width", 296);
  const [moreSheet, setMoreSheet] = useState(false);
  const [toEarlier, setToEarlier] = useState(false);
  const moreOpen = sidebar.phone ? moreSheet : more.open;
  const showMore = (open: boolean) => (setToEarlier(false), sidebar.phone ? setMoreSheet(open) : setMore((was) => ({ ...was, open })));
  const moreButton = useRef<HTMLButtonElement>(null);
  const [moreMenu, setMoreMenu] = useState(false);
  const [moreEver, setMoreEver] = useState(moreOpen);
  if (moreOpen && !moreEver) setMoreEver(true);
  const [customizeSlot, setCustomizeSlot] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const open = (e: Event) => {
      const { view, earlier } = (e as CustomEvent<{ view: MoreView; earlier?: boolean }>).detail;
      setMore({ open: !phoneNow.current, view });
      setMoreSheet(phoneNow.current);
      setToEarlier(!!earlier);
    };
    window.addEventListener(OPEN_MORE, open);
    return () => window.removeEventListener(OPEN_MORE, open);
  }, []);
  // Beside an open panel the page keeps to the room that is left: up to a flat sidebar's line, and 8px from a card.
  const besideNav = nav.open ? nav.width + (sidebarFloating ? 16 : 0) : 0;
  const besideChat = sidebar.panel ? sidebar.width + 16 : 0;
  const moreFits = useWindowOf(besideNav + besideChat + moreWidth + 16 + PAGE_LEAST);
  const panelsAreCards = useSyncExternalStore(onThemeChanged, panelsFloat);
  const moreTakes = more.open && !sidebar.phone && moreFits ? roomOf(moreWidth, panelsAreCards) : 0;
  const beside = { marginLeft: besideNav, marginRight: besideChat + moreTakes };
  // Home's Apps (shell/panels/PagePanels.tsx). In all tabs what is open is put away, and comes back.
  const homePanels = usePagePanels("home", main, onHome && !allTabs);
  /** A sheet of Home's is up, on a phone: it has the foot of the page, so its corners are out of sight. */
  const homeSheet = homePanels.phone && !!homePanels.open;
  // A new tab's page and an app's start page have the assistant in their corner too, but not with an app beside them, which has that corner. Their panels are their own.
  const [panePanels, setPanePanels] = useState<PanePanels>({ taken: 0, sheet: false });
  // A panel of the shell's own page in front (Explore's, shell/panels/PagePanels.tsx BesidePage): where it goes, and the room it takes.
  const [place, setPlace] = useState<HTMLElement | null>(null);
  const [pageBeside, setPageBeside] = useState<PanePanels>({ taken: 0, sheet: false });
  const besidePage = useMemo(() => (place && !allTabs ? { place, tell: setPageBeside } : undefined), [place, allTabs]);
  const onPane = !!active && isPagePane(active) && !side && !panePanels.frame;
  /** An app is under the chat's floating panel: the one in front, beside it, or a draft's page or an app `alto dev` serves, which have no tab. */
  const appUnder = (inApp && !onPane) || location.pathname.startsWith("/dev/");
  // While the header is put away, its first group is on the page instead, where Customize is at the other end, and the header leaves it that place as it slides in. An app has its own bar there, so over one only with the sidebar open, which is under it.
  const navOut = barHides && !allTabs && (nav.open || !(appUnder || side));
  const navGroup = (
    <>
      <NavToggle nav={nav} />
      {!sidebar.phone && <HistoryButtons />}
    </>
  );
  /** Search or a phone's menu is over the window under the header. */
  const covered = nav.sheet || findingOver;
  /** There is one new tab at a time. While it is open the button is off, and the keys go to it. In front already, New has nowhere to go. */
  const newTab = () => {
    if (allTabs && tabs.includes(NEW_TAB_ID)) return zoom.current?.leave(NEW_TAB_ID);
    if (active === NEW_TAB_ID) return;
    openTab(NEW_TAB_ID);
    navigate(`/apps/${NEW_TAB_ID}`);
  };
  /** One of the shell's pages: from all tabs, out of its card there when it has one, also when it is the one in front. */
  const goPage = (href: string) => {
    const id = href === "/" ? HOME_TAB_ID : pageTabAt(href);
    if (allTabs && id && allOpen.includes(id)) return zoom.current?.leave(id);
    // Library is an app: its tab, when it is open, as it was left there.
    const library = href === LIBRARY_PATH && tabs.find((tab) => isBrowseApp(getTabInfo(tab)?.app?.did) && !getTabInfo(tab)?.file);
    if (library) return goTab(library);
    navigate(href, { replace: href === location.pathname });
  };
  /** The tab of what is in front, if it has one. */
  const frontTab = active ?? pageTab ?? (onHome ? HOME_TAB_ID : undefined);
  const frontFile = useTabFile(frontTab ?? "");
  const toolsOf = frontFile && appManifest(frontFile.app).mcp === true && !guestOf(accountNow()) ? frontFile : null;
  const goTab = (id: string) => {
    if (allTabs) return zoom.current?.leave(id);
    if (id === frontTab) return;
    if (isPageId(id)) navigate(tabHref(id));
    else openAt({ id }, navigate);
  };
  const toggleAllTabs = () => (allTabs ? zoom.current?.leave() : setAllTabs(true));
  useShortcut(NEW_TAB_KEY, newTab);
  useShortcut(ALL_TABS_KEY, toggleAllTabs);
  useShortcut(SETTINGS_KEY, openSettings);
  return (
    <AddMenu value={add}>
    <NavOpen value={nav.open || nav.peek || nav.sheet}>
    <div data-deploy-check="shell" style={{ "--bar-h": barH, "--header-h": barHides ? "0px" : barH, "--nav-top": barHides ? barH : "0px", "--nav-room": navOut && !nav.open ? `${NAV_ROOM}px` : "0px", "--beside": `${onPane ? panePanels.taken : homePanels.covers + pageBeside.taken}px`, "--more": `${more.open && !sidebar.phone ? moreWidth + 16 : 0}px` } as CSSProperties} className={`shell fixed top-[var(--vv-top,0px)] left-0 right-0 h-[var(--vv-height,100dvh)] flex flex-col overflow-hidden bg-background [--bar-surface:var(--kit-surface)] [--bar-shadow:var(--kit-shadow-pill)] [--bar-icon:var(--kit-icon)] [--bar-hover:var(--kit-hover)] [--bar-press:var(--kit-press)] [&:has(.panel-edge[data-sizing])_iframe]:pointer-events-none ${barPeek === "in" ? "[&_iframe]:pointer-events-none" : ""} ${inApp ? " in-app" : ""}`}>
        {/* The header is the window's top, from edge to edge, and under it are the page and the panels that open beside it, as an app's are under its bar (apps/pages): at the start the sidebar that goes places (NavSidebar.tsx), at the end the assistant (Sidebar.tsx). */}
        {/* Behind Home, a new tab's page and an app's start page, the whole window: the panels beside the page are over it too. */}
        {(onHome || (active && isPagePane(active) && !panePanels.frame)) && <Wallpaper />}
        {/* What Search or a phone's open menu covers (`covered`) is inert, all of it: these tabs, the page and its panels, the chat and its face. The header isn't: its button closes the menu, and a press of anything in it closes Search. */}
        <div className="contents" inert={covered}>
          {allTabs && <AllTabs ref={zoom} tabs={allOpen} front={frontTab} beside={beside} onStay={() => (staying.current = true)} onNew={newTab} onClose={() => setAllTabs(false)} />}
        </div>
        {/* The header, as a site's: a pane of glass over a line, solid if Customize says so, so the page that scrolls
           under it (and Home's wallpaper) shows through, blurred, with no bars of its own for what is in it
           (--bar-surface, --bar-shadow). --bar-h is its height, with the status bar's inset, and --header-h the room it takes, none while it is put away: the page, an app's pane
           (.app-host) and the panels start under it. It is one row, of what is open: the sidebar's toggle; Back and
           Forward (HistoryButtons.tsx; a phone has its own); Home, as a tab that is always there and has no
           Close (HomeTab); the open apps' tabs, the shell's own pages among them (shell/tabs/tab-ids.ts PAGE_TABS); after the last
           one a new tab, whose page is where one goes from and searches (shell/tabs/NewTabPane.tsx), so the pages have no links
           here beside their own tabs; and at its end, while there are any, Update (a new version waits), the agents pinned
           to it (PinnedAgents) and Home's Tips; then Search (QuickOpen.tsx), all tabs (AllTabs.tsx) and More, a menu of panels (MorePanel.tsx), as one group. It has,
           with a keyboard, no button for the assistant: over an open app its keys open it (agents/assistant/assistant.ts);
           nor for the person, who is in the page's corner and the sidebar. A phone's is the same
           made for a finger: the toggle is a menu button (NavSidebar.tsx NavMenu), which has the pages too, Home's tab is
           its icon alone, and what is in the row is 36px. */}
        {/* What the pointer rests on: under the bar once that is in, so the pointer never leaves both on the way. */}
        {barHides && <div className="top-edge absolute top-0 inset-x-0 z-10 h-1.5" onPointerEnter={(e) => e.pointerType === "mouse" && onTop(true)} onPointerLeave={() => onTop(false)} aria-hidden />}
        {!NATIVE_BAR && (
          <header className={`header absolute top-0 left-0 right-0 z-10 h-[var(--bar-h)] ${barHides ? "motion-safe:[transition:translate_300ms_var(--kit-ease)]" : ""} ${barOut ? "not-has-focus-visible:-translate-y-full" : ""} min-w-0 flex flex-col ${headerGlass ? glass : "bg-background"} [box-shadow:inset_0_-1px_color-mix(in_srgb,var(--fg)_8%,transparent)] [--bar-surface:transparent] [--bar-shadow:none] pt-[var(--safe-top)]`}>
            {/* A phone's open menu is under this row, over the page: any press here but the menu's own button puts it away, also one that goes nowhere (All tabs, the tab in front). */}
            <div onClickCapture={(e) => (setFinding(false), nav.sheet && !(e.target as Element).closest(".nav-toggle") && nav.setSheet(false))} className={`flex-1 min-h-0 min-w-0 flex items-center gap-1 pr-[max(8px,var(--safe-right))] pl-[max(8px,var(--safe-left))] ${titleBar ? windowBar : ""}`}>
              {navOut ? <div className="flex-none" style={{ width: NAV_ROOM - 6 }} /> : <div className={sidebar.phone ? "flex-none flex items-center" : floatBar}>{navGroup}</div>}
              <AppTabs side={side} onHome={onHome} small={sidebar.phone} onPick={allTabs ? (id) => zoom.current?.leave(id) : undefined} />
              <div className={sidebar.phone ? "contents" : floatBar}>
                <IconButton icon="add-01" label="New tab" tip="New tab" shortcut={NEW_TAB_KEY} disabled={tabs.includes(NEW_TAB_ID)} className="disabled:opacity-40 disabled:pointer-events-none" onClick={newTab} />
              </div>
              {/* The tabs keep some of the row: past that the pinned agents' names give way. */}
              <div className="flex-none max-w-[60%] flex items-center gap-1 ml-auto">
                <PinnedAgents />
                {/* Alto Desktop's own page has the corner taken: there the assistant's button is in the row. So it is over an open app where the person may have no keys for it: on a phone, and on a touch screen. */}
                {thisMac && <AssistantButton open={sidebar.open} always />}
                {inApp && !onPane && (
                  <div className={sidebar.phone ? "contents" : "hidden no-hover:contents"}>
                    <AssistantButton open={sidebar.open} />
                  </div>
                )}
                {onHome && <TipsBar />}
                <div role="group" aria-label="Tabs" className={sidebar.phone ? "flex-none flex items-center" : floatBar}>
                  {/* Not over an app on a phone, where the tabs need the room. */}
                  {!(sidebar.phone && inApp && !onPane) && <IconButton icon="search-01" label="Search" tip="Search" shortcut="mod+k" aria-expanded={finding} onClick={() => !finding && setFinding(true)} />}
                  <IconButton icon="copy-01" label="All tabs" tip="All tabs" shortcut={ALL_TABS_KEY} aria-expanded={allTabs} onClick={toggleAllTabs} />
                  <IconButton ref={moreButton} icon="more-horizontal" label="More" tip="More" aria-haspopup="menu" aria-expanded={moreMenu} onClick={() => setMoreMenu((was) => !was)} />
                  {moreMenu && (
                    // The panel that is open is checked, and a pick of it puts it away.
                    <Menu label="More" anchor={moreButton.current} align="end" sideOffset={10} onClose={() => setMoreMenu(false)}>
                      {MORE_VIEWS.map((v) => {
                        const on = moreOpen && more.view === v.id;
                        if (v.id === "tools" && !toolsOf && !on) return null;
                        return <MenuItem key={v.id} icon={v.icon} checked={on} onClick={() => (on ? showMore(false) : openMore(v.id))}>{v.label}</MenuItem>;
                      })}
                    </Menu>
                  )}
                </div>
              </div>
            </div>
          </header>
        )}
        {/* A page that fills it to the edges (its root has `fills`), as an open app does, scrolls inside itself, so .main keeps no room for a scrollbar. */}
        {/* On a phone, Home pulls down to load again, drawn by Home itself (components/usePullToRefresh.ts), so it
           works where the browser has no pull of its own (a home-screen web app, a web view) and nothing bounces
           anywhere. .main doesn't bounce under Home either, so only the pull moves it. Only on Home (.home-dashboard,
           pages/Dashboard.tsx), not every .home: an agent's session (pages/Agents.tsx) is a .home too, and a pull
           there is its own. */}
        {/* Beside an open panel it keeps to the room that is left (`beside`), so the card covers none of it: it gives way as the card comes in, and keeps up with a drag of the card's edge with no easing between. */}
        {/* Under all tabs it is inert, and lets the cards behind it be pressed: what is open lies over them (AllTabs.tsx). */}
        <main ref={main} style={{ ...beside, marginRight: beside.marginRight + pageBeside.taken }} inert={allTabs || covered} data-all-tabs={allTabs || undefined} className={`main group/main data-all-tabs:overflow-hidden motion-safe:[transition:margin_300ms_var(--kit-ease)] [.shell:has(.panel-edge[data-sizing=drag])_&]:[transition:none] [&:has(.home-dashboard)]:[overscroll-behavior-y:none] relative flex-1 min-h-0 flex overflow-x-hidden overflow-y-auto [scrollbar-gutter:stable] [overscroll-behavior:contain] [-webkit-overflow-scrolling:touch] pt-[var(--header-h)] pr-[var(--safe-right)] pb-[var(--safe-bottom)] pl-[var(--safe-left)] [&:has(>_:is(.fills,.app-host.active))]:overflow-hidden [&:has(>_:is(.fills,.app-host.active))]:[scrollbar-gutter:auto]`}>
          {/* A page that fails (a lazy page whose download failed) stops alone: the open apps beside it stay. Going elsewhere clears it. */}
          <ErrorBoundary
            resetOn={location.pathname}
            fallback={(error) => (
              <div className={appMessage} role="alert">
                <h2>This page stopped</h2>
                <IfGone error={error} gone={GONE}>
                  <p>{errorText(error)}</p>
                  <button onClick={() => window.location.reload()}>Reload</button>
                </IfGone>
              </div>
            )}
          >
            <Suspense fallback={<SkeletonWait label="Opening the page" className={pageWait} />}>
              <RouteShown where={where} page={!active || isBuiltinId(active)} />
              <BesidePageContext value={besidePage}>
                <Outlet />
              </BesidePageContext>
            </Suspense>
          </ErrorBoundary>
          <TellPanePanels value={setPanePanels}>
            <CustomizeSlot value={customizeSlot}>
            <AppHost side={side}>
              {draftBeside && (
                <LazyPart>
                  <DraftBeside key={draftBeside} id={draftBeside} tab={active!} wide={wide} open={draftOver} onHide={() => setDraftOver(false)} />
                </LazyPart>
              )}
            </AppHost>
            </CustomizeSlot>
          </TellPanePanels>
        </main>
        {/* A page's bar and panels, Home's or Explore's (BesidePage): over the page, not in it, where it would scroll, and between the sidebar and the docked chat. */}
        <div
          ref={setPlace}
          inert={covered}
          className="absolute inset-y-0 overflow-hidden pointer-events-none [&>:not([inert],.pointer-events-none)]:pointer-events-auto motion-safe:[transition:left_300ms_var(--kit-ease),right_300ms_var(--kit-ease)] [.shell:has(.panel-edge[data-sizing=drag])_&]:[transition:none]"
          style={{ left: beside.marginLeft, right: beside.marginRight }}
        >
          {onHome && <HomeBar panels={homePanels} bar={!allTabs} />}
        </div>
        {/* More, between the page's own panels and the docked chat. */}
        {moreEver && (
          <div inert={covered} className="absolute inset-y-0 z-8 overflow-hidden pointer-events-none [&>:not([inert])]:pointer-events-auto motion-safe:[transition:right_300ms_var(--kit-ease)] [.shell:has(.panel-edge[data-sizing=drag])_&]:[transition:none]" style={{ left: 0, right: besideChat }}>
            <LazyPart onFail={() => showMore(false)}>
              <MorePanel
                open={moreOpen}
                view={more.view}
                sheet={sidebar.phone}
                over={!moreFits}
                width={moreWidth}
                onWidth={setMoreWidth}
                onOpen={showMore}
                onClose={() => (showMore(false), moreButton.current?.focus({ preventScroll: true }))}
                tabs={allOpen}
                front={frontTab}
                toolsOf={toolsOf}
                onPick={(id) => (setMoreSheet(false), goTab(id))}
                onHome={onHome}
                earlier={toEarlier}
                slot={setCustomizeSlot}
              />
            </LazyPart>
          </div>
        )}
        {/* Explore, the app: its panel is the shell's, in the same place. */}
        {active && isExploreApp(activeDid) && (
          <BesidePageContext value={besidePage}>
            <LazyPart>
              <StoreInfo key={active} tab={active} />
            </LazyPart>
          </BesidePageContext>
        )}
        {navOut && <div className={`nav-bar absolute z-11 motion-safe:[transition:left_300ms_var(--kit-ease),top_300ms_var(--kit-ease)] ${nav.open || nav.peek ? barInPanel : ""} ${nav.open ? `${sidebarFloating ? "top-2.5 left-[calc(var(--safe-left)_+_18px)]" : "top-[7px] left-[calc(var(--safe-left)_+_10px)]"}` : "top-[7px] left-[max(8px,var(--safe-left))]"} ${floatBar}`}>{navGroup}</div>}
        <div className="contents" inert={findingOver}>
          <NavPanel nav={nav} onHome={onHome} onNew={newTab} onPage={goPage} />
        </div>
        <div className="contents" inert={covered}>
          <ChatPanel sidebar={sidebar} appUnder={appUnder} tab={active ?? draftAt(location.pathname) ?? pageTab ?? (onHome ? HOME_TAB_ID : undefined)} />
        </div>
      {/* The assistant in the bottom right corner of the shell's own pages, a new tab's and a start page among them, Alto's eyes or the app's icon, as high as the person's pill, which opens the app in its small panel over it (Sidebar.tsx). Not over an open app, nor while the panel is docked. */}
      {(!inApp || onPane) && !thisMac && !sidebar.panel && !allTabs && !homeSheet && !(sidebar.phone && moreSheet) && !pageBeside.sheet && !(onPane && panePanels.sheet) && (
        <div className="chat-face fixed flex right-[calc(16px_+_var(--beside)_+_var(--more))] motion-safe:[transition:right_300ms_var(--kit-ease)] [.shell:has(.panel-edge[data-sizing=drag])_&]:[transition:none] bottom-[calc(18px_+_var(--safe-bottom))] z-30" inert={covered}>
          {/* Beside it: over it is the panel. */}
          <Tooltip
            side="left"
            shortcut={assistant ? "mod+." : undefined}
            trigger={
              picked ? (
                <button type="button" {...face} className={`${face.className} size-8 rounded-full bg-transparent shadow-kit-pill [--icon:32px] [&_.icon-tile]:rounded-full`} aria-label={askName(assistant)}>
                  <AppIcon name={picked.name} icon={picked.icon} appKey={picked.key} />
                </button>
              ) : (
                <AgentDots pill glass={clear.ask} label={askName(assistant)} {...face} />
              )
            }
          >
            {askName(assistant)}
          </Tooltip>
        </div>
      )}
      {/* The person, or a guest's Sign in, in the other corner of the same pages. A new tab's page and a start page have it themselves. */}
      {!NATIVE_BAR && !thisMac && !inApp && (
        <AccountButton className="fixed left-[max(16px,var(--safe-left))] bottom-[calc(14px_+_var(--safe-bottom))] z-30" away={nav.open || nav.peek || covered || allTabs || homeSheet || (sidebar.phone && moreSheet) || pageBeside.sheet} onHome={onHome} />
      )}
      <NoStoreTab />
      {add.dialogs}
      <DropToInstall />
      <Said />
      <NoticesCorner />
      <LazyPart background>
        <DraftsLeft />
      </LazyPart>
      <InstallLink />
      <DbatBroker />
      <AllowSheet />
      {prompting && (
        <LazyPart>
          <PermissionPrompts />
        </LazyPart>
      )}
      {signInProblem() && (
        <LazyPart>
          <SignInProblem />
        </LazyPart>
      )}
      {voiceShown && (
        <LazyPart>
          <VoiceNotice />
        </LazyPart>
      )}
      {picking && (
        <LazyPart>
          <FilePicker />
        </LazyPart>
      )}
      {bridgeReady && (
        <LazyPart background>
          <AgentBridge />
        </LazyPart>
      )}
      {settings && !allowWanted && (
        <LazyPart>
          {/* Accounts is asked for as a pane of Settings, and is a dialog of its own. */}
          {settings === "accounts" ? (
            <AccountsDialog setting={setting} onClose={closeSettings} />
          ) : (
            <SettingsDialog pane={settings} setting={setting} onPane={setSettings} onClose={closeSettings} />
          )}
        </LazyPart>
      )}
      {share && (
        <LazyPart>
          <ShareSheet key={share.liveWorker} app={share.app} liveWorker={share.liveWorker} title={share.title} onClose={() => setShare(null)} />
        </LazyPart>
      )}
      {finding && (
        <LazyPart onFail={closeFinding}>
          <QuickOpen onOver={setFindingOver} onClose={closeFinding} />
        </LazyPart>
      )}
    </div>
    </NavOpen>
    </AddMenu>
  );
}

/** Beside the route's page, so it is there once that is (its code loaded): the page has shown (platform/telemetry/timing-watch.ts). An app's pane tells for itself. */
function RouteShown({ where, page }: { where: string; page: boolean }) {
  useEffect(() => {
    if (page) pageShown(where);
    else going(where);
  }, [where, page]);
  return null;
}

/** A badge in words, for a screen reader, as iOS says an app's. */
const badgeWords = (count: number) => (count > 99 ? "more than 99 new items" : count === 1 ? "1 new item" : `${count} new items`);

/** The count an app put on its tab (alto.setBadge), as quiet as the tab's dev tag; nothing at 0. */
function TabBadge({ count }: { count: number }) {
  if (!count) return null;
  return (
    <>
      <span className="tab-badge flex-none min-w-4 h-4 py-0 px-1.5 rounded-full bg-accent-soft text-caption leading-[16px] font-book text-accent-ink text-center tabular-nums select-none" aria-hidden>
        {count > 99 ? "99+" : count}
      </span>
      <span className="sr-only">{badgeWords(count)}</span>
    </>
  );
}

/** How long the pointer rests on a tab before its preview shows. */
const PEEK_MS = 300;

type Reorder = ReturnType<typeof useReorder<string>>;

/** Explore's app has no tab while nobody's store is an app: the shell's own page is Explore then, also in its place. */
function NoStoreTab() {
  const store = storeRole.use();
  const tabs = useTabs();
  const info = useTabInfoVersion();
  const navigate = useNavigate();
  useEffect(() => {
    if (store !== null) return;
    for (const id of tabs) {
      if (!isExploreApp(getTabInfo(id)?.app?.did)) continue;
      const front = activeAppId(window.location.pathname) === id;
      closeTab(id);
      if (front) navigate(STORE_PATH, { replace: true });
    }
  }, [store, tabs, info, navigate]);
  return null;
}

/** Home's tab, and the open apps' tabs. Drag these to reorder (touch: hold, then drag). A right-click, or a touch held still, opens a tab's menu (TabMenu). `small`: Home's is its icon alone. `onPick`: what a press does instead of going to the tab, while all tabs show. */
function AppTabs({ side, onHome, small, onPick }: { side: string | undefined; onHome: boolean; small: boolean; onPick?: (id: string) => void }) {
  const tabs = useTabs();
  // The tab shown: an app's, or the tab of the shell's page the person is on.
  const { pathname } = useLocation();
  const active = activeAppId(pathname) ?? pageTabAt(pathname) ?? (onHome ? HOME_TAB_ID : undefined);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  // The tab the pointer rests on, whose preview shows (TabPreview): after a moment, and on the next tab at once while one shows. A press puts it away.
  const [peek, setPeek] = useState<Peek>();
  const peekTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const onPeek = (next?: Peek, now?: boolean) => {
    clearTimeout(peekTimer.current);
    if (now || (next && peek)) setPeek(next);
    else if (next) peekTimer.current = setTimeout(() => setPeek(next), PEEK_MS);
    else
      peekTimer.current = setTimeout(() => {
        setPeek((was) => was && { ...was, out: true });
        peekTimer.current = setTimeout(() => setPeek(undefined), PEEK_OUT_MS);
      }, 100);
  };
  useEffect(() => () => clearTimeout(peekTimer.current), []);
  const peeked = peek && !onPick && !menu && peek.id !== active && peek.id !== side && (peek.id === HOME_TAB_ID || tabs.includes(peek.id)) ? peek : undefined;
  const reorder = useReorder<string>({
    items: tabs,
    getId: (id) => id,
    onLift: (id, x, y) => {
      unhover(id);
      cancelPreload(id);
      setMenu({ id, x, y });
    },
    onDragStart: () => {
      unhover();
      for (const id of tabs) cancelPreload(id);
      setMenu(null);
    },
    onReorder: reorderTabs,
  });
  useTabSlide(reorder.gridRef, active);
  return (
    <>
    <HomeTab active={active === HOME_TAB_ID} small={small} onPick={onPick} peeked={peeked?.id === HOME_TAB_ID && !peeked.out} onPeek={onPeek} />
    {/* Open apps: the strip in the header, drawn as the kit's WebPreview has its tabs (packages/ui/src/kit/strip.css): 4px
       apart, narrower as there are more, and then it scrolls sideways.
       Its padding at its sides, which its margin takes back, is where tabs that scroll by fade out, so a press there
       is what is beside the strip's. */}
    <ul
      className="app-tabs relative isolate flex items-center gap-1 flex-initial min-w-0 -mx-4 px-4 pointer-events-none! [&>*]:pointer-events-auto [mask-image:linear-gradient(to_right,transparent,#000_16px,#000_calc(100%_-_16px),transparent)] list-none overflow-x-auto [overscroll-behavior-x:contain] [scroll-padding:0_16px] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [&[hidden]]:hidden"
      ref={reorder.gridRef}
      role="tablist"
      aria-label="Open apps"
      hidden={tabs.length === 0}
      onScroll={() => onPeek(undefined, true)}
    >
      {tabs.map((id) => (
        <AppTab key={id} id={id} active={id === active} reorder={reorder} onPick={onPick} peeked={peeked?.id === id && !peeked.out} onPeek={onPeek} onMenu={(x, y) => setMenu({ id, x, y })} />
      ))}
    </ul>
    {peeked && <TabPreview peek={peeked} />}
    {/* Outside the tabs: no press in the menu reaches a tab's drag or preload. */}
    {menu && tabs.includes(menu.id) && <AppTabMenu key={menu.id} id={menu.id} active={menu.id === active} x={menu.x} y={menu.y} onClose={() => setMenu(null)} />}
    </>
  );
}

// The kit's .doctab: the one shown is on a flat gray, with no line around it, and the others are quiet until the pointer is
// on them, or their preview shows.
const tabShape = "h-7 items-center rounded-[10px] text-(color:--kit-ink-3) select-none motion-safe:[transition:color_150ms_var(--kit-ease)]";
const tabTone = (active: boolean, peeked: boolean) => (active ? "active [&.app-tab]:text-ink" : `[&.app-tab]:hover:text-ink ${peeked ? "[&.app-tab]:text-ink" : ""}`);

/** Home, as the first tab, drawn as the tabs after it are. It is always there, so it has no Close and no menu, doesn't move, and stays as they scroll by. */
function HomeTab({ active, small, onPick, peeked, onPeek }: { active: boolean; small: boolean; onPick?: (id: string) => void; peeked: boolean; onPeek: (next?: Peek, now?: boolean) => void }) {
  const goHome = useGoHome();
  return (
    <a
      href="/"
      className={`app-tab home-tab-link ${tabShape} flex-none flex gap-1.5 text-[length:13px] leading-[18px] no-underline outline-none focus-visible:bg-kit-hover focus-visible:text-ink ${small ? "w-9 justify-center" : "px-2.5"} ${active ? "bg-kit-hover" : ""} ${tabTone(active, peeked)}`}
      aria-label="Home"
      aria-current={active ? "page" : undefined}
      draggable={false}
      onPointerEnter={(e) => {
        if (e.pointerType === "mouse" && e.buttons === 0) onPeek(active ? undefined : { id: HOME_TAB_ID, tab: e.currentTarget });
      }}
      onPointerLeave={() => onPeek()}
      onPointerDown={() => onPeek(undefined, true)}
      onClick={(e) => {
        if (!onPick || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return goHome(e);
        e.preventDefault();
        onPick(HOME_TAB_ID);
      }}
    >
      <Icon name="home-01" size={small ? 16 : 14} />
      {!small && "Home"}
    </a>
  );
}

/** Tab `id`'s menu (TabMenu), at the point it was asked for. */
function AppTabMenu({ id, active, x, y, onClose }: { id: string; active: boolean; x: number; y: number; onClose: () => void }) {
  const name = useTabInfo(id)?.name ?? "…";
  const file = useTabFile(id);
  const agents = useFileAgents(file);
  const closeIt = useCloseTab();
  const brought = useBrought(id);
  return <TabMenu name={name} brought={brought} file={file} agents={agents} x={x} y={y} onClose={onClose} onCloseTab={() => closeIt(id, active)} />;
}

function AppTab({ id, active, reorder, onPick, peeked, onPeek, onMenu }: { id: string; active: boolean; reorder: Reorder; onPick?: (id: string) => void; peeked: boolean; onPeek: (next?: Peek, now?: boolean) => void; onMenu: (x: number, y: number) => void }) {
  const info = useTabInfo(id);
  const file = useTabFile(id);
  const agents = useFileAgents(file);
  // The newest session with the file open: the mark at the tab's end opens it in Agents.
  const agent = agents?.attached[0];
  const awake = useIsAwake(id);
  const count = useTabBadge(id);
  const navigate = useNavigate();
  const name = info?.name ?? "…";
  const ref = useRef<HTMLLIElement>(null);

  // The selected tab scrolls into view, again as any tab's name loads: each one moves the tabs after it.
  const names = getTabs().map((tab) => getTabInfo(tab)?.name).join("\n");
  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active, names]);
  const closeIt = useCloseTab();
  const close = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    closeIt(id, active);
  };
  return (
    // A tab as the kit's WebPreview has one (packages/ui/src/kit/strip.css .doctab): 28px high and 238px wide, narrower as
    // there are more, down to 88px, and then the strip scrolls. What is at its end is always there, each in its own
    // place after the name: its agent, and Close.
    <li
      ref={ref}
      className={`app-tab ${tabShape} relative w-[238px] min-w-22 shrink grow-0 inline-flex [--icon:14px] [&_.icon-tile]:rounded-xs [-webkit-touch-callout:none] [&:has(.dev-tag)]:min-w-31 [.app-tabs.reordering>&]:[transition:transform_0.2s_cubic-bezier(0.2,0.8,0.2,1)] motion-reduce:[.app-tabs.reordering>&]:[transition:none]! [.app-tabs.reordering>&.is-dragging]:z-2 [&:is(.is-dragging,.is-settling)]:bg-background [&:is(.is-dragging,.is-settling)]:[background-image:linear-gradient(var(--kit-hover),var(--kit-hover))] [.app-tabs.reordering>&.is-dragging]:[transition:none] [&.is-settling]:z-2 [&.is-lifted]:bg-kit-hover ${tabTone(active, peeked)}${info?.error ? " has-error" : ""}`}
      role="tab"
      aria-selected={active}
      data-id={id}
      onPointerEnter={(e) => {
        if (e.pointerType === "mouse" && e.buttons === 0) onPeek(active ? undefined : { id, tab: e.currentTarget });
      }}
      onPointerMove={(e) => {
        if (e.pointerType === "mouse" && e.buttons === 0 && !active) hover(id, () => id);
      }}
      onPointerLeave={(e) => {
        onPeek();
        if (e.pointerType === "mouse" && e.buttons === 0) unhover(id);
      }}
      onPointerDown={(e) => {
        onPeek(undefined, true);
        if (e.button === 0 && !active) preload(id);
        reorder.onPointerDown(id, e);
      }}
      onPointerCancel={() => {
        unhover(id);
        cancelPreload(id);
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        // A touch hold lifts the tab for dragging, which opens its menu (AppTabs' onLift).
        if (reorder.touchActive()) return;
        // From the keyboard's menu key there is no point: under the tab.
        const r = e.currentTarget.getBoundingClientRect();
        onMenu(e.clientX || r.left, e.clientY || r.bottom);
      }}
      // The others have their preview, which this would lie over.
      title={active ? info?.title : undefined}
    >
      <TabSelection className={`-z-1 bg-kit-hover [:is(.is-dragging,.is-settling,.is-lifted)>&]:hidden`} />
      <NavLink
        to={tabHref(id)}
        className="app-tab-link flex-1 min-w-0 h-7 flex items-center gap-1.5 py-0 pr-1 pl-2.5 rounded-[inherit] text-inherit text-[length:13px] leading-[18px] no-underline outline-none focus-visible:bg-kit-hover focus-visible:text-ink"
        draggable={false}
        onDragStart={(e) => e.preventDefault()}
        onClick={(e) => {
          // The click that ends a drag doesn't select the tab.
          if (reorder.consumeClick(e.detail)) {
            e.preventDefault();
            return;
          }
          if (onPick && e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
            e.preventDefault();
            onPick(id);
            return;
          }
          // The selected tab is where the person is: clicking it again leaves the URL and its Forward history alone.
          if (active && e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
            e.preventDefault();
            return;
          }
          // Waking a sleeping tab paints its frame behind what shows first so switching never flashes a blank pane.
          if (!active && !awake && e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
            e.preventDefault();
            openAt({ id }, navigate);
          }
        }}
        onAuxClick={(e) => e.button === 1 && close(e)}
      >
        <TabIcon info={info} name={name} id={id} size={14} />
        <span className={appTabName}><TabName info={info} /></span>
        {info?.dev && <span className="dev-tag flex-none h-4 py-0 px-1.5 rounded-full bg-accent-soft text-caption leading-[16px] font-book text-accent-ink select-none">dev</span>}
        <TabBadge count={count} />
      </NavLink>
      {agent && (
        // The tab's agent: its mark, before Close.
        <button
          type="button"
          className="app-tab-agent flex-none w-5 h-5 mr-1 p-0 inline-flex items-center justify-center border-none rounded-[50%] bg-transparent outline-none [&:is(:hover,:focus-visible)]:bg-kit-press"
          aria-label={`${agent.name}, in ${name}: open in Agents`}
          title={`${agent.name}: open in Agents`}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => showAgent(agent.id)}
        >
          <AgentMark />
        </button>
      )}
      {/* Close, last in the tab and always there, as Base's is: 20px, a little more to hit than it shows. */}
      <button
        className="app-tab-close relative flex-none w-5 h-5 mr-1 p-0 inline-flex items-center justify-center border-none rounded-[50%] bg-transparent text-(color:--kit-ink-2) [transition:background-color_150ms_cubic-bezier(0.215,0.61,0.355,1),color_150ms_cubic-bezier(0.215,0.61,0.355,1)] after:content-[''] after:absolute after:top-1/2 after:left-1/2 after:w-6 after:h-6 after:[translate:-50%_-50%] [&:is(:hover,:focus-visible)]:bg-kit-press [&:is(:hover,:focus-visible)]:text-ink outline-none"
        aria-label={`Close ${name}`}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={close}
      >
        <Icon name="cancel-01" size={12} />
      </button>
    </li>
  );
}

