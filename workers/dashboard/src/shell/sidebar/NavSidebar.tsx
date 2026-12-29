import { createContext, lazy, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent, type ReactNode } from "react";
import { FileName, extOf } from "../../components/FileName";
import { canRename, changeFile } from "../../files/change-file";
import { deleteAsk, deleteGuards } from "../../lib/delete-question";
import { LazyPart } from "../../components/ErrorBoundary";
import { folderPicture } from "alto-ui/folder";
import { appPin, folderPin, pinnedThings, setPinned, usePinned } from "../../lib/pinned";
import { useLocation, useNavigate } from "react-router";
import { Sidebar, SidebarAccount, SidebarFold, SidebarGroup, SidebarItem, SidebarSection, type RowPreview } from "alto-ui/kit/sidebar";
import { usePeek } from "alto-ui/kit/peek";
import { useAccounts, useCloudSignIn } from "../../lib/accounts";
import { useAssistant } from "../../agents/assistant/assistant";
import { isBrowseApp } from "../../lib/public-apps";
import { listApps, onAppsChanged, type AppSummary } from "../../lib/apps";
import { glassParts, onThemeChanged, sidebarFloats } from "../../lib/theme";
import { useAddedApps } from "../../apps/catalog/added-apps";
import { useOpenedApps } from "../../lib/opened-apps";
import { useRemovals } from "../../lib/remove-app";
import { isAppItself } from "../../lib/live-files";
import { NEW_TAB_ID, startId } from "../../tabs/tab-ids";
import { isUnread } from "../../lib/cloud";
import { deleteDraftText, listDevApps, onDevAppsChanged, promotedApp, type DevAppSummary } from "../../developer/dev-store";
import { openHomeFile, type HomeFile } from "../../lib/files";
import { MAC_PAGE, onMac, useMacApp } from "../../lib/mac-app";
import { altoDesktop } from "../../lib/alto-desktop";
import { useUpdate } from "../../apps/updates/update";
import { useHomeView } from "../home/home-view";
import { failed } from "../../lib/say";
import { signIn } from "../../lib/sign-in";
import { useFiles } from "../../files/use-files";
import { browseAt, openBrowse } from "../../files/browser/open-browse";
import { useKept } from "../../lib/use-kept";
import { useOpenApp } from "../../lib/use-open-app";
import { useStorePlace } from "../../lib/store-role";
import { DOCS, DOCS_NAME, PRODUCT_NAME } from "../../name";
import { activeAppId } from "../../tabs/navigation/addresses";
import { AppIcon } from "../../components/AppIcon";
import { Avatar } from "../../components/Avatar";
import { Button, IconButton } from "../../components/Button";
import { AltoMenu, GuestFigure } from "../header/HeaderMenus";
import { usePages } from "../header/HeaderNav";
import { ConfirmDialog } from "../../components/HomeSheets";
import { useAppActs } from "../../apps/catalog/AppActs";
import { Menu, MenuItem, MenuLabel, MenuSeparator, MenuSub } from "../../components/Menu";
import { useHelp } from "../../components/Help";
import { Icon, IconSwap } from "../../components/Icon";
import { UnderPanel } from "../../components/Panels";
import { FilePicture, IconPicture, PagePicture } from "./RowPicture";
import { Tooltip } from "../../components/Tooltip";
import { flatBar } from "../../components/looks";

const RenameDialog = lazy(() => import("../../components/RenameDialog").then((m) => ({ default: m.RenameDialog })));

/** Its width at first, and the least and the most a drag of its edge makes it: Agentbase's, in px, as the shell's rem is 14. */
const WIDTH = 288;
const LIMITS = [192, 448] as const;
/** The most Recents has, and by app the most of each: Search has them all. */
const RECENTS = 20;
const OF_APP = 10;

/**
 * Alto's sidebar, a column under the header along the window's start: whether it is open and how wide, kept for this
 * device. On a `phone` it is the header's menu instead (NavMenu), over the page under the header, and going
 * anywhere puts it away, as does what acts on the page under it: Tips, a pick in Home's Customize. ⌘B or Ctrl+B opens and closes
 * it. `away`: not there at all, and what is kept stays. While it is shut, the pointer resting on its toggle floats it, as a card,
 * over the page (`peek`) till the pointer has left both; a press of the toggle then keeps it open.
 */
export function useNavSidebar(phone: boolean, away = false) {
  const { key } = useLocation();
  const [kept, set] = useKept("alto:nav-sidebar", true);
  const [width, setWidth] = useKept("alto:nav-width", WIDTH);
  const [up, setUp] = useState(false);
  const view = useHomeView();
  useEffect(() => setUp(false), [key, phone, view]);
  const open = !phone && !away && kept;
  const { peek, onRest } = usePeek(!phone && !away && !kept, ".nav-panel, .nav-toggle");
  const toggle = () => (away ? undefined : phone ? setUp((was) => !was) : set(!kept));
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key?.toLowerCase() !== "b" || !(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.defaultPrevented) return;
      if (document.querySelector("dialog:modal")) return;
      e.preventDefault();
      if (!e.repeat) toggle();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });
  return { phone, open, setOpen: set, peek: peek === "in", onRest, width, setWidth, sheet: phone && up, setSheet: setUp, toggle };
}

/**
 * The sidebar's toggle, first in the tabs' row, before Back and Forward (HistoryButtons.tsx): its icon and its name say whether the panel is open, with no tint; shut, the panel floats in while the pointer rests on it. On a phone it is the
 * header's menu button, first in that row, as Base's NavBar has one while it is collapsed: three lines, which a cross takes
 * the place of while the menu is open.
 */
export function NavToggle({ nav: { phone, open, onRest, sheet, toggle } }: { nav: ReturnType<typeof useNavSidebar> }) {
  if (phone)
    return (
      <IconButton className="nav-toggle" label={sheet ? "Close menu" : "Open menu"} aria-expanded={sheet} aria-controls="nav-menu" onClick={toggle}>
        <IconSwap name={sheet ? "cancel-01" : "menu-01"} />
      </IconButton>
    );
  const label = `${open ? "Hide" : "Show"} sidebar`;
  return (
    // Its tip is beside it: under it is the panel.
    <Tooltip
      side="right"
      shortcut="mod+b"
      trigger={
        <IconButton
          className="nav-toggle"
          label={label}
          icon={open ? "sidebar-left" : "layout-align-left"}
          onClick={toggle}
          onPointerEnter={(e) => e.pointerType === "mouse" && onRest(true)}
          onPointerLeave={() => onRest(false)}
        />
      }
    >
      {label}
    </Tooltip>
  );
}

// The kit's sidebar (alto-ui/kit/sidebar.css) in the shell: its type, its hairline, and the shell's own icons and faces at the kit's sizes. A section's button that has its blue dot (a filter is set) shows without the pointer, so the dot is seen.
const navLook = "nav-sidebar flex-1 min-h-0 text-ui leading-ui [--icon:16px] [&_.sidebar-end:has([data-badge=on])]:opacity-100! [&_.sidebar-foot]:[--line:var(--border)] [&_.icon-tile]:rounded-xs [&_.sidebar-account>.avatar]:w-5 [&_.sidebar-account>.avatar]:h-5 [&_.sidebar-account>.avatar]:border-none [&_.sidebar-account>.avatar]:bg-foreground [&_.sidebar-account>.avatar]:text-background [&_.sidebar-account>.avatar]:text-[length:9px]";

/** Whether the sidebar is there, open or floating, or on a phone the menu that is it, for a page that has the person in its corner: its foot has them then. */
export const NavOpen = createContext(false);

/**
 * The sidebar, a flat column under the header along the window's start, or a card as Customize says and while it peeks in, of glass unless Customize says not (Panels.tsx UnderPanel), which has its toggle; on a
 * phone, the header's menu.
 */
/** `onNew`: goes to the new tab, the one that is open or one it opens; `onPage`: to one of the shell's pages, by its address (both Layout.tsx). */
export function NavPanel({ nav, onHome, onNew, onPage }: { nav: ReturnType<typeof useNavSidebar>; onHome: boolean; onNew: () => void; onPage: (href: string) => void }) {
  const { phone, open, setOpen, peek, width, setWidth, sheet, setSheet } = nav;
  const glass = useSyncExternalStore(onThemeChanged, glassParts).sidebar;
  const floats = useSyncExternalStore(onThemeChanged, sidebarFloats);
  return (
    <>
      {!phone && (
        <div className="nav-panel contents">
          <UnderPanel label="Sidebar" open={open || peek} floating={peek} flat={!peek && !floats} under="var(--nav-top)" clear={glass} onOpen={setOpen} width={width} limits={LIMITS} onWidth={setWidth}>
            <div className={`${navLook} pt-2`}>
              <Places onHome={onHome} onNew={onNew} onPage={onPage} />
            </div>
          </UnderPanel>
        </div>
      )}
      {sheet && <NavMenu onClose={() => setSheet(false)} onHome={onHome} onNew={onNew} onPage={onPage} />}
    </>
  );
}

const inDocs = (path: string) => path === DOCS || path.startsWith(`${DOCS}/`);

// A row of the menu, as Base's NavBar has one in its sheet (.os-navbar-sheetlink): 56px over a hairline, 18px words, quiet until it is where the person is or the pointer is on it.
const menuLink =
  "flex items-center justify-between gap-2 w-full min-h-14 py-0 px-1 border-0 border-b border-b-border rounded-none bg-transparent text-ink-secondary text-[length:18px] leading-6 [font-family:inherit] font-normal text-start no-underline outline-none [transition:color_150ms_ease-out] [&:is(:hover,:focus-visible,[aria-current=page],[aria-expanded=true])]:text-ink";

/**
 * A phone's menu, which the header's first button opens: Base's NavBar as it is while collapsed (base-omega-six.vercel.app/NavBar,
 * .os-navbar-sheet). It fills the window under the header, coming in from 6px over its place: the shell's
 * pages, each a row over a hairline; Pinned and Recents, each a row that folds its own open under it (MenuFold); Help & docs and Trash;
 * and at its foot New, a new tab, and signed out Sign in under it, each as wide as the window. A pick puts it away, and so does Escape.
 * It has the focus as it opens, what it covers is inert (Layout.tsx), and the button has the focus again as it closes.
 */
function NavMenu({ onClose, onHome, onNew, onPage }: { onClose: () => void; onHome: boolean; onNew: () => void; onPage: (href: string) => void }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const signedOut = useAccounts().cloud.status === "signed-out";
  const { signInLabel } = useCloudSignIn();
  const pages = usePages();
  const menu = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const it = menu.current!;
    it.focus({ preventScroll: true });
    // Not from another button of the header, which stays in reach. In Safari a press of a button leaves the focus nowhere (the body).
    return () => void ((it.contains(document.activeElement) || document.activeElement === document.body) && document.querySelector<HTMLElement>(".header .nav-toggle")?.focus());
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || document.querySelector("dialog:modal, [role=menu]")) return;
      e.preventDefault();
      onClose();
      document.querySelector<HTMLElement>(".header .nav-toggle")?.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  // A link, so it opens in a new browser tab as one does.
  const to = (href: string, go: () => void = () => void navigate(href)) => ({
    href,
    onClick: (e: MouseEvent) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      onClose();
      go();
    },
  });
  return (
    // A dialog, as what is drawn over the page is known by that (pages/Agents.tsx OVER).
    <div ref={menu} id="nav-menu" role="dialog" aria-label="Menu" tabIndex={-1} className="nav-menu outline-none absolute inset-x-0 top-[var(--header-h)] bottom-0 z-40 flex flex-col bg-background motion-safe:[animation:nav-menu-in_250ms_var(--kit-ease)_both]">
      <nav className="flex-1 min-h-0 overflow-auto pt-2 pr-[max(16px,var(--safe-right))] pb-4 pl-[max(16px,var(--safe-left))]" aria-label="Main menu">
        <a className={menuLink} aria-current={onHome ? "page" : undefined} {...to("/", () => onPage("/"))}>
          Home
        </a>
        {pages.map((p) => (
          <a key={p.href} className={menuLink} aria-current={p.selected ? "page" : undefined} {...to(p.href, () => onPage(p.href))}>
            <span className="flex items-center gap-2">
              {p.name}
              {p.badge && <span className="sidebar-badge">{p.badge}</span>}
            </span>
          </a>
        ))}
        {/* What a fold has is the kit's sidebar rows (sidebar.css), at the size Base's menu has what is under a row: 40px, 16px words, 10px corners; a row that is a button is plain here as in the sidebar, whose own rule for that this isn't in. A pick of one puts the menu away; a button that opens a menu, or folds rows, isn't one. */}
        <div
          className={`${navLook} text-[length:16px]! leading-[22px]! [&_.sidebar-item>:is(a,button)]:h-10! [&_.sidebar-item>:is(a,button)]:rounded-[10px]! [&_.sidebar-item>:is(a,button)]:pl-4! [&_.sidebar-item>button]:border-0 [&_.sidebar-item>button]:bg-transparent [&_.sidebar-item>button]:[font:inherit] [&_.sidebar-item>.sidebar-end]:top-1.5! [&_.sidebar-end]:opacity-100!`}
          onClick={(e) => (e.target as Element).closest(".sidebar-item > :is(a, button)") && onClose()}
        >
          <Recents Section={MenuFold} />
        </div>
        <a className={menuLink} aria-current={inDocs(pathname) ? "page" : undefined} {...to(DOCS)}>
          {DOCS_NAME}
        </a>
        <a className={menuLink} aria-current={pathname === "/trash" ? "page" : undefined} {...to("/trash")}>
          Trash
        </a>
      </nav>
      <div className="flex-none flex flex-col gap-2 pt-4 pr-[max(16px,var(--safe-right))] pb-[calc(16px_+_var(--safe-bottom))] pl-[max(16px,var(--safe-left))]">
        <Button className={wide} onClick={() => (onClose(), onNew())}>
          New
        </Button>
        {signedOut && (
          <Button outlined className={wide} onClick={() => signIn()}>
            {signInLabel}
          </Button>
        )}
      </div>
    </div>
  );
}

/** A row of the menu that folds what it has open under itself, as Base's NavBar has one (.os-navbar-acc): a chevron at its end turns over, and its rows open in 250ms. `end`: a button beside the chevron. */
function MenuFold({ label, end, children }: { label: string; end?: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button type="button" className={menuLink} aria-expanded={open} onClick={() => setOpen(!open)}>
        {label}
        <span className={`flex-none text-(color:--kit-ink-2) motion-safe:[transition:rotate_250ms_var(--kit-ease)] ${open ? "rotate-180" : ""}`}>
          <Icon name="arrow-down-01" size={20} />
        </span>
      </button>
      {end && <div className="absolute top-3.5 right-9">{end}</div>}
      <div className={`grid motion-safe:[transition:grid-template-rows_250ms_var(--kit-ease)] ${open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`} inert={!open}>
        <div className={`min-h-0 overflow-hidden ${open ? "pt-2 pb-3 border-b border-b-border" : ""}`}>{children}</div>
      </div>
    </div>
  );
}

// A row's picture, on the card beside the sidebar (RowPicture.tsx).
const pageOf = (at: string, icon: ReactNode): RowPreview => (on) => <PagePicture at={at} icon={icon} on={on} />;
const fileOf = (file: HomeFile): RowPreview => (on) => <FilePicture file={file} on={on} />;
const iconOf = (colors: string | undefined, icon: ReactNode): RowPreview => () => <IconPicture colors={colors}>{icon}</IconPicture>;

/**
 * What is in the panel, laid out as Agentbase's: New, a new tab, and under it Home and the shell's other pages
 * (HeaderNav.tsx), each lit while that is where the person is; then Recents, the files the person had open last, the
 * newest first; then Help & docs and Trash; and at its foot the person, over Alto's menu. Each row has its picture on a card beside the sidebar, while the pointer rests on it.
 */
function Places({ onHome, onNew, onPage }: { onHome: boolean; onNew: () => void; onPage: (href: string) => void }) {
  const navigate = useNavigate();
  const pages = usePages();
  const { pathname } = useLocation();
  const newTab = `/apps/${NEW_TAB_ID}`;
  const onNewTab = pathname === newTab;
  const page = pages.find((p) => p.selected)?.href;
  const selection = useRef<HTMLSpanElement>(null);
  const picked = useRef<Element | null>(null);
  // Follow the link the router selected. A single fill can reverse mid-slide without moving a row.
  useLayoutEffect(() => {
    const fill = selection.current!;
    const link = fill.parentElement!.querySelector("a[aria-current]");
    fill.toggleAttribute("data-slide", !!link && link === picked.current && !fill.hidden);
    picked.current = null;
    fill.hidden = !link;
    if (link) fill.style.transform = `translateY(${link.parentElement!.offsetTop}px)`;
  }, [onNewTab, onHome, page]);
  // A link, so it opens in a new browser tab as one does.
  const to = (href: string, go: () => void = () => void navigate(href)) => ({
    href,
    onClick: (e: MouseEvent) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      picked.current = e.detail > 0 && !("pointerType" in e.nativeEvent && e.nativeEvent.pointerType === "touch") ? e.currentTarget : null;
      go();
    },
  });
  return (
    <Sidebar
      label={PRODUCT_NAME}
      nav={
        <div className="relative isolate [&_a[aria-current]]:bg-transparent! [&_a[aria-current]]:transition-none! no-hover:[&_a:not(:focus-visible)]:bg-transparent! motion-reduce:[&_a]:transition-none! contrast-more:[&_a[aria-current]]:underline! forced-colors:[&_a[aria-current]]:underline!">
          <span ref={selection} aria-hidden className="pointer-events-none absolute inset-x-0 top-0 -z-1 h-8 rounded-[14px] bg-kit-hover motion-safe:can-hover:data-slide:[transition:transform_220ms_var(--kit-ease)]" />
          <SidebarItem media={<Icon name="add-01" />} selected={onNewTab} preview={pageOf(newTab, <Icon name="add-01" />)} {...to(newTab, onNew)}>
            New
          </SidebarItem>
          <SidebarItem media={<Icon name="home-01" />} selected={onHome} preview={pageOf("/", <Icon name="home-01" />)} {...to("/", () => onPage("/"))}>
            Home
          </SidebarItem>
          {pages.map((p) => (
            <SidebarItem key={p.href} media={p.media} selected={p.selected} badge={p.badge} preview={pageOf(p.href, p.media)} {...to(p.href, () => onPage(p.href))}>
              {p.name}
            </SidebarItem>
          ))}
        </div>
      }
      last={
        <>
          <SidebarItem media={<Icon name="book-open-01" />} selected={inDocs(pathname)} preview={pageOf(DOCS, <Icon name="book-open-01" />)} {...to(DOCS)}>
            {DOCS_NAME}
          </SidebarItem>
          <SidebarItem media={<Icon name="delete-02" />} selected={pathname === "/trash"} preview={pageOf("/trash", <Icon name="delete-02" />)} {...to("/trash")}>
            Trash
          </SidebarItem>
        </>
      }
      foot={
        // The person (a guest's Sign in without the arrows a name has, as the page's corner has it), and beside them Update, while a new version waits whose toast was put away, and on a Mac Alto for Mac, except in it.
        <div className="flex items-center gap-1 [&>.sidebar-account]:flex-1 [&>.sidebar-account]:min-w-0 [&>.sidebar-account:has(.guest-figure)>svg]:hidden">
          <Person onHome={onHome} />
          <Update />
          <GetMac />
        </div>
      }
    >
      <Recents />
    </Sidebar>
  );
}

/** A button as wide as the menu and 44px high: its foot's New and Sign in. */
const wide = "w-full h-11! text-body! font-medium!";

/** The person: the first signed-in account's face and name, or for a guest Sign in, as the page's corner has it while the sidebar is away (HeaderMenus.tsx AccountButton). A press opens Alto's menu over it, as wide as it, with Help as rows beside it. */
function Person({ onHome }: { onHome: boolean }) {
  const { accounts, cloud } = useAccounts();
  const first = accounts[0];
  const unread = isUnread(cloud);
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  // The tips are Home's.
  const help = useHelp({ tips: onHome });
  const guest = !first && cloud.status === "signed-out";
  const who = first?.label ?? "Account";
  return (
    <>
      <SidebarAccount
        ref={button}
        name={guest ? "Sign in" : who}
        detail={unread && !first ? "Can't check sign-in" : undefined}
        media={guest ? <GuestFigure /> : <Avatar label={who} image={first?.image} text={who.slice(0, 2)} />}
        aria-label={guest ? `Sign in: ${PRODUCT_NAME} menu` : `${PRODUCT_NAME} menu: ${unread && !first ? "can't check your sign-in" : who}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      />
      {open && <AltoMenu anchor={button.current} side="top" align="start" onClose={() => setOpen(false)} help={help.actions} />}
      {help.video}
    </>
  );
}

/** A new version of Alto, once its toast was put away (apps/updates/update.tsx): a press loads it. As quiet as the buttons beside it, but in blue. */
function Update() {
  const update = useUpdate();
  if (!update?.dismissed) return null;
  return (
    <div className={`${flatBar} [&&]:[--bar-icon:var(--kit-tint-ink)] [&&_button:hover]:[--bar-icon:var(--kit-tint-ink)]`}>
      <IconButton icon="refresh" label={update.label} tip={update.label} onClick={update.run} />
    </div>
  );
}

/** Alto for Mac's page (lib/mac-app.ts), on a Mac, once a build is out; not in the app itself. */
function GetMac() {
  const navigate = useNavigate();
  const mac = useMacApp();
  if (!mac || !onMac() || altoDesktop()) return null;
  return (
    <div className={flatBar}>
      <IconButton icon="download-01" label="Get Alto for Mac" tip="Get Alto for Mac" onClick={() => void navigate(MAC_PAGE)} />
    </div>
  );
}

/** A row's More, at its end under the pointer: a menu of what can be done with the thing. */
function More({ name, children }: { name: string; children: ReactNode }) {
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <IconButton ref={button} size="sm" icon="more-horizontal" label={`More for ${name}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)} />
      {open && (
        <Menu label={name} anchor={button.current} align="start" onClose={() => setOpen(false)}>
          {children}
        </Menu>
      )}
    </>
  );
}

/**
 * When a file last changed, which is its place in Recents: opening one doesn't move it. As its host says (a file on a
 * host), and no earlier than when it first came to this device, so a file opened here for the first time starts at
 * the top. A file on this device alone has no time of its last change: it stays where it came in.
 */
const changed = (f: HomeFile) => Math.max(f.updated ?? 0, f.liveFile?.createdAt ?? f.at ?? 0);

/** One of Recents: a file opened here, an app opened here, or a draft. */
type Recent = {
  /** Its place: when it last changed. */
  at: number;
  /** When it was last used (opened, or changed), which is whether it is in Recents at all. */
  used: number;
  name: string;
} & ({ kind: "file"; file: HomeFile } | { kind: "app"; app: AppSummary } | { kind: "draft"; draft: DevAppSummary });

/** The app it is of, by its id, or its DID where the app isn't here. */
const appOf = (r: Recent) => (r.kind === "file" ? r.file.app.id || r.file.app.bundleId : r.kind === "app" ? r.app.id : r.draft.id);

/** How Recents shows, kept on this device, after Agentbase's Filter and sort: which kinds (any number of them; none is every kind), how far back, its groups and its order. */
type RecentsView = { kinds: Recent["kind"][]; since: "any" | "day" | "week" | "month"; group: "none" | "app" | "date" | "kind"; sort: "recent" | "name" };
const KINDS: { value: Recent["kind"]; label: string }[] = [
  { value: "file", label: "Files" },
  { value: "app", label: "Apps" },
  { value: "draft", label: "App drafts" },
];
const DAY = 24 * 60 * 60 * 1000;
const SINCE: { value: RecentsView["since"]; label: string; days: number }[] = [
  { value: "any", label: "Any time", days: Infinity },
  { value: "day", label: "Today", days: 1 },
  { value: "week", label: "Past week", days: 7 },
  { value: "month", label: "Past month", days: 30 },
];
const GROUPS: { value: RecentsView["group"]; label: string }[] = [
  { value: "none", label: "None" },
  { value: "app", label: "App" },
  { value: "date", label: "Date" },
  { value: "kind", label: "Kind" },
];
const SORTS: { value: RecentsView["sort"]; label: string }[] = [
  { value: "recent", label: "Last changed" },
  { value: "name", label: "Name" },
];
const label = <T extends string>(of: { value: T; label: string }[], value: T) => of.find((o) => o.value === value)!.label;
/** How many calendar days before `now` a time is: 0 for today. Rounded, as a day the clocks change on is an hour longer or shorter. */
const daysAgo = (at: number, now: number) => Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / DAY);
/** The day a thing was last touched, as a group's name. */
const dayOf = (at: number, now: number) => {
  const days = daysAgo(at, now);
  return days <= 0 ? "Today" : days === 1 ? "Yesterday" : days < 7 ? "Previous 7 days" : days < 30 ? "Previous 30 days" : "Older";
};

/**
 * Recents: what the person had open or worked on last, whatever it is: files, apps and the apps being made
 * (drafts), the last changed first. The assistant keeps its conversations itself. Opening one doesn't move it: only a change to it does. Each has its app's icon, as in Library. By app it is
 * Apps instead: each app once, its files folded under it by their names; else the apps the person added are in an Apps of their own over it. Under the pointer the section has Filter
 * and sort, and each row More. `Section`: what its two sections are drawn as, the sidebar's or a fold of the phone's menu.
 */
function Recents({ Section = SidebarSection }: { Section?: (props: { label: string; end?: ReactNode; children: ReactNode }) => ReactNode }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { goFromHere, launch } = useOpenApp(failed);
  const tree = useFiles();
  // The apps being made.
  const [drafts, setDrafts] = useState<DevAppSummary[]>([]);
  useEffect(() => {
    const read = () => void listDevApps().then(setDrafts, () => {});
    read();
    return onDevAppsChanged(read);
  }, []);
  // One put on Home is that app there, not a draft.
  const [installed, setInstalled] = useState<Set<string>>();
  // The apps here, and when each was opened as an app (lib/opened-apps.ts): one opened is in Recents.
  // Not one being removed, which is off Home already.
  const [listed, setApps] = useState<AppSummary[]>([]);
  const { removing } = useRemovals();
  const apps = useMemo(() => listed.filter((a) => !removing.has(a.id)), [listed, removing]);
  const opened = useOpenedApps();
  const added = useAddedApps();
  // The apps the rows above are: the assistant's and the store's, and Library.
  const assistant = useAssistant()?.did;
  const store = useStorePlace().did;
  useEffect(() => {
    const read = () =>
      void listApps().then(
        (apps) => (setApps(apps), setInstalled(new Set(apps.map((a) => a.id)))),
        () => setInstalled(new Set()),
      );
    read();
    return onAppsChanged(read);
  }, []);
  const [keptView, setView] = useKept<RecentsView>("alto:recents", { kinds: [], since: "any", group: "none", sort: "recent" });
  // Conversations were a kind here once: a filter kept from then has the others.
  const view = useMemo(() => ({ ...keptView, kinds: keptView.kinds.filter((kind) => KINDS.some((k) => k.value === kind)) }), [keptView]);
  const filtered = view.kinds.length > 0 || view.since !== "any";
  const [filter, setFilter] = useState<HTMLElement | null>(null);
  const [deleting, setDeleting] = useState<DevAppSummary>();
  const tab = activeAppId(pathname);
  // What the person pinned (lib/pinned.ts), the newest pin first: over Recents, only while there are some, and
  // not in Recents too.
  const pins = usePinned();
  const files = useMemo(() => (tree && !(tree instanceof Error) ? tree.files : []), [tree]);
  // Which of them are an app itself, not a file of it (live-files.ts), or its home file as its host says.
  const isApp = useMemo(() => {
    const here = files.flatMap((f) => f.liveFile ?? []);
    const apps = new Set(files.filter((f) => f.home || (f.liveFile && isAppItself(f.app, f.liveFile, here))));
    return (f: HomeFile) => apps.has(f);
  }, [files]);
  const shown = useMemo(() => {
    const now = Date.now();
    // When each app that keeps no files first ran here and last did, by what this device has of it (`isApp`).
    // A home file on a host says only the last: its tab, come back to, is the app used, but it alone puts no app in Recents.
    const ran = new Map<string, { first: number; last: number }>();
    for (const f of files) {
      if (!f.at || !isApp(f)) continue;
      const was = ran.get(f.app.id);
      ran.set(f.app.id, { first: Math.min(was?.first ?? Infinity, f.liveWorker ? Infinity : (f.liveFile?.createdAt ?? f.at)), last: Math.max(was?.last ?? 0, f.at) });
    }
    const all: Recent[] = [
      ...files.flatMap((file): Recent[] => (file.at && !isApp(file) && !pins.includes(file.key) ? [{ kind: "file", at: changed(file), used: Math.max(file.at, changed(file)), name: file.title, file }] : [])),
      // An app opened as one (from Home, Search): its start page, or its home file, which isn't a row above.
      // And an app that keeps no files: it is the app, not a file of it. An app has nothing to change, so it stays
      // where it came in: by when it was first opened here. Not an app that opens its last-used file: that is a row above.
      ...apps.flatMap((app): Recent[] => {
        // One the person added is in Apps from then on: here by app, else in the section over Recents.
        const joined = view.group === "app" ? added[app.id] : undefined;
        if (added[app.id] && !joined) return [];
        const at = Math.min(opened[app.id]?.first ?? Infinity, ran.get(app.id)?.first ?? Infinity, joined ?? Infinity);
        const its = files.filter((f) => f.app.id === app.id && f.at);
        if (app.bundleId === store || app.bundleId === assistant || isBrowseApp(app.bundleId)) return [];
        const opensFile = !joined && !app.extension && its.length > 0 && !its.some(isApp);
        return at < Infinity && !opensFile && !pins.includes(appPin(app.id)) ? [{ kind: "app", at, used: Math.max(opened[app.id]?.last ?? 0, ran.get(app.id)?.last ?? 0, joined ?? 0), name: app.name, app }] : [];
      }),
      ...drafts.flatMap((draft): Recent[] => (installed && !promotedApp(draft, installed) ? [{ kind: "draft", at: draft.updatedAt, used: draft.updatedAt, name: draft.name, draft }] : [])),
    ];
    const since = SINCE.find((s) => s.value === view.since)!.days;
    // Which are in it: the ones used last, so one opened today is here whenever it last changed. Then their order,
    // by their last change: opening one doesn't move it.
    const of = new Map<string, number>();
    return all
      .filter((r) => (!view.kinds.length || view.kinds.includes(r.kind)) && daysAgo(r.used, now) < since)
      .sort((a, b) => b.used - a.used)
      .filter((r, i) => {
        if (view.group !== "app") return i < RECENTS;
        of.set(appOf(r), (of.get(appOf(r)) ?? 0) + 1);
        return of.get(appOf(r))! <= OF_APP;
      })
      .sort((a, b) => (view.sort === "name" ? a.name.localeCompare(b.name) : b.at - a.at));
  }, [files, isApp, drafts, installed, view, pins, apps, opened, added, store, assistant]);
  const groups = useMemo(() => {
    if (view.group === "none" || view.group === "app") return undefined;
    const now = Date.now();
    const by = new Map<string, Recent[]>();
    for (const r of shown) {
      const name = view.group === "date" ? dayOf(r.at, now) : label(KINDS, r.kind);
      by.set(name, [...(by.get(name) ?? []), r]);
    }
    // Days from the newest; kinds in their own order.
    const order = view.group === "date" ? ["Today", "Yesterday", "Previous 7 days", "Previous 30 days", "Older"] : KINDS.map((k) => k.label);
    return order.flatMap((name) => (by.has(name) ? [{ name, rows: by.get(name)! }] : []));
  }, [shown, view.group]);
  // By app: each with its files, by name whatever the order of those, so using one never moves it. One not here has them too, and a draft is an app of its own.
  const byApp = useMemo(() => {
    if (view.group !== "app") return undefined;
    const by = new Map<string, Recent[]>();
    for (const r of shown) by.set(appOf(r), [...(by.get(appOf(r)) ?? []), r]);
    const all = [...by].map(([id, rows]) => ({ id, rows, name: rows[0]!.kind === "file" ? rows[0]!.file.app.name : rows[0]!.name }));
    return all.sort((a, b) => a.name.localeCompare(b.name));
  }, [shown, view.group]);
  /** While Recents isn't by app: the apps the person added, by name, and not the ones a row above or Pinned has. */
  const addedApps = byApp ? [] : apps.filter((a) => added[a.id] && !pins.includes(appPin(a.id)) && a.bundleId !== store && a.bundleId !== assistant && !isBrowseApp(a.bundleId)).sort((a, b) => a.name.localeCompare(b.name));
  const [folded, setFolded] = useKept<string[]>("alto:folded-apps", []);

  // A link, so it opens in a new browser tab as one does.
  const to = (href: string) => ({
    href,
    onClick: (e: MouseEvent) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      navigate(href);
    },
  });
  const openFile = (file: HomeFile) => void openHomeFile(file).then(goFromHere(), failed);
  // What a file's menu does to it, as its card on a start page does (apps/start/StartPane.tsx): Rename for who may (their
  // own file), Share, and Delete, which asks first.
  const [renaming, setRenaming] = useState<HomeFile>();
  const [trashing, setTrashing] = useState<HomeFile>();
  const fileActs = (file: HomeFile) => (
    <>
      <MenuSeparator />
      {canRename(file) && (
        <MenuItem icon="pencil-edit-02" onClick={() => setRenaming(file)}>
          Rename
        </MenuItem>
      )}
      <MenuItem icon="share-03" onClick={() => void changeFile(file, "share").catch(failed)}>
        Share
      </MenuItem>
      <MenuSeparator />
      <MenuItem icon="delete-02" danger onClick={() => setTrashing(file)}>
        Delete
      </MenuItem>
    </>
  );
  /** An app's row: a file-based app's start page, where its files are, whatever of its is open; any other app as Home opens it. */
  const openOf = (app: AppSummary) => (app.extension ? goFromHere()(startId(app.id)) : void launch(app.id));
  // An app's menu, as Home's has it for one, and its App info.
  const acts = useAppActs(apps, { openApp: openOf, open: (what) => void what().then(goFromHere(), failed), fail: failed });
  const appParts = (app: AppSummary) => ({
    media: <AppIcon name={app.name} icon={app.icon} appKey={app.key} />,
    // Its start page, or the home file it opens on.
    selected: !!tab && (tab === startId(app.id) || appTabs.has(`${app.id} ${tab}`)),
    preview: iconOf(app.icon, <AppIcon name={app.name} icon={app.icon} appKey={app.key} />),
    onClick: () => openOf(app),
    end: <More name={app.name}>{acts.items(app)}</More>,
  });
  const appRow = (app: AppSummary) => (
    <SidebarItem key={app.id} {...appParts(app)}>
      {app.name}
    </SidebarItem>
  );
  /** The tabs that are an app itself, by the app's id. */
  const appTabs = new Set(files.flatMap((f) => (isApp(f) && f.liveFile ? [`${f.app.id} ${f.liveFile.id}`] : [])));
  const pinned = pinnedThings(pins, apps, files, tree && !(tree instanceof Error) ? tree.folders : undefined);
  /** An app with its files under it: it opens as any app's row, and the chevron folds them. One with none is its row alone. */
  const appRows = ({ id, rows }: { id: string; rows: Recent[] }) => {
    const its = rows.filter((r) => r.kind === "file");
    if (!its.length) return row(rows[0]!);
    const { app } = its[0]!.file;
    const open = !folded.includes(id);
    const fold = () => setFolded(open ? [...folded, id] : folded.filter((f) => f !== id));
    return (
      <SidebarFold
        key={id}
        label={app.name}
        open={open}
        onFold={fold}
        // One that isn't here has nothing to open, and no menu.
        {...(app.id ? appParts(app) : { media: <AppIcon name={app.name} icon={app.icon} appKey={app.key} />, onClick: fold })}
      >
        {its.map((r) => row(r, true))}
      </SidebarFold>
    );
  };
  /** `under`: under its app's row, which has the icon. */
  const row = (r: Recent, under?: boolean) =>
    r.kind === "file" ? (
      <SidebarItem
        key={r.file.key}
        media={!under && <AppIcon name={r.file.app.name} icon={r.file.app.icon} appKey={r.file.app.key} />}
        selected={!!tab && r.file.liveFile?.id === tab}
        preview={fileOf(r.file)}
        onClick={() => openFile(r.file)}
        end={
          <More name={r.name}>
            <MenuItem icon="arrow-up-right-01" onClick={() => openFile(r.file)}>
              Open
            </MenuItem>
            <MenuItem icon="folder-01" onClick={() => void openBrowse(browseAt(r.file.host, r.file.folder)).then(goFromHere(), failed)}>
              Show in Library
            </MenuItem>
            <MenuItem icon="pin" onClick={() => setPinned(r.file.key, true)}>
              Pin
            </MenuItem>
            {fileActs(r.file)}
          </More>
        }
      >
        <FileName name={r.name} ext={extOf(r.file)} />
      </SidebarItem>
    ) : r.kind === "app" ? (
      appRow(r.app)
    ) : (
      <SidebarItem
        key={r.draft.id}
        media={<AppIcon name={r.draft.name} icon={r.draft.icon} appKey={r.draft.id} />}
        selected={pathname === `/dev/${r.draft.id}`}
        preview={iconOf(r.draft.icon, <AppIcon name={r.draft.name} icon={r.draft.icon} appKey={r.draft.id} />)}
        {...to(`/dev/${r.draft.id}`)}
        end={
          <More name={r.name}>
            <MenuItem icon="arrow-up-right-01" onClick={() => navigate(`/dev/${r.draft.id}`)}>
              Open
            </MenuItem>
            <MenuSeparator />
            <MenuItem icon="delete-02" danger onClick={() => setDeleting(r.draft)}>
              Delete
            </MenuItem>
          </More>
        }
      >
        {r.name}
      </SidebarItem>
    );
  const choices = <T extends string>(of: { value: T; label: string }[], value: T, pick: (value: T) => void) =>
    of.map((o) => (
      <MenuItem key={o.value} checked={o.value === value} onClick={() => pick(o.value)}>
        {o.label}
      </MenuItem>
    ));
  return (
    <>
      {renaming && (
        <LazyPart onFail={() => setRenaming(undefined)}>
          <RenameDialog name={renaming.title} onClose={() => setRenaming(undefined)} onRename={(name) => void changeFile(renaming, "rename", { name }).catch(failed)} />
        </LazyPart>
      )}
      {trashing && (
        <ConfirmDialog
          {...deleteAsk([trashing])}
          busy="Deleting…"
          onClose={() => setTrashing(undefined)}
          onConfirm={() =>
            changeFile(trashing, "delete", deleteGuards(trashing))
              .catch(failed)
              .then(() => setTrashing(undefined))
          }
        />
      )}
      {acts.info}
      {pinned.length > 0 && (
        <Section label="Pinned">
          {pinned.map((p) => {
            if ("app" in p) return appRow(p.app);
            if ("folder" in p) {
              const { host, id, name, color } = p.folder;
              const open = () => void openBrowse(browseAt(host, id)).then(goFromHere(), failed);
              return (
                <SidebarItem
                  key={folderPin(host, id)}
                  media={<img className="flex-none" src={folderPicture({ color })} alt="" width={16} height={16} draggable={false} />}
                  preview={iconOf(undefined, <img src={folderPicture({ color })} alt="" width={56} height={56} draggable={false} />)}
                  onClick={open}
                  end={
                    <More name={name}>
                      <MenuItem icon="arrow-up-right-01" onClick={open}>
                        Open in Library
                      </MenuItem>
                      <MenuItem icon="pin" onClick={() => setPinned(folderPin(host, id), false)}>
                        Unpin
                      </MenuItem>
                    </More>
                  }
                >
                  {name}
                </SidebarItem>
              );
            }
            const { file } = p;
            return (
            <SidebarItem
              key={file.key}
              media={<AppIcon name={file.app.name} icon={file.app.icon} appKey={file.app.key} />}
              selected={!!tab && file.liveFile?.id === tab}
              preview={fileOf(file)}
              onClick={() => openFile(file)}
              end={
                <More name={file.title}>
                  <MenuItem icon="arrow-up-right-01" onClick={() => openFile(file)}>
                    Open
                  </MenuItem>
                  <MenuItem icon="pin" onClick={() => setPinned(file.key, false)}>
                    Unpin
                  </MenuItem>
                  {fileActs(file)}
                </More>
              }
            >
              <FileName name={file.title} ext={extOf(file)} />
            </SidebarItem>
            );
          })}
        </Section>
      )}
      {addedApps.length > 0 && <Section label="Apps">{addedApps.map(appRow)}</Section>}
      <Section label={byApp ? "Apps" : "Recents"} end={<IconButton size="sm" icon="filter-horizontal" label={filtered ? "Filter and sort: a filter is set" : "Filter and sort"} tip="Filter and sort" data-badge={filtered ? "on" : "off"} aria-haspopup="menu" aria-expanded={!!filter} onClick={(e) => setFilter(filter ? null : e.currentTarget)} />}>
        {/* Only the files opened on this device, all in the first answer: the person may have others. */}
        {tree && !(tree instanceof Error) && shown.length === 0 && <p className="m-0 py-1.5 px-2.5 text-kit-ink-2">{filtered ? "Nothing matches." : "What you open shows up here."}</p>}
        {byApp?.map(appRows) ??
          groups?.map((g) => (
            <SidebarGroup key={g.name} label={g.name}>
              {g.rows.map((r) => row(r))}
            </SidebarGroup>
          )) ??
          shown.map((r) => row(r))}
      </Section>
      {filter && (
        <Menu label="Filter and sort" anchor={filter} align="start" width={224} onClose={() => setFilter(null)}>
          <MenuLabel>Filter</MenuLabel>
          {/* Any number of kinds: none picked is every kind, which is how it starts. */}
          <MenuSub label="Kind" value={view.kinds.length === 0 ? "Any" : view.kinds.length === 1 ? label(KINDS, view.kinds[0]!) : `${view.kinds.length} kinds`}>
            {KINDS.map((k) => (
              <MenuItem key={k.value} checked={view.kinds.includes(k.value)} keepOpen onClick={() => setView({ ...view, kinds: view.kinds.includes(k.value) ? view.kinds.filter((v) => v !== k.value) : [...view.kinds, k.value] })}>
                {k.label}
              </MenuItem>
            ))}
          </MenuSub>
          <MenuSub label="Last used" value={label(SINCE, view.since)}>
            {choices(SINCE, view.since, (since) => setView({ ...view, since }))}
          </MenuSub>
          <MenuSeparator />
          <MenuLabel>Sort</MenuLabel>
          <MenuSub label="Group by" value={label(GROUPS, view.group)}>
            {choices(GROUPS, view.group, (group) => setView({ ...view, group }))}
          </MenuSub>
          <MenuSub label="Sort by" value={label(SORTS, view.sort)}>
            {choices(SORTS, view.sort, (sort) => setView({ ...view, sort }))}
          </MenuSub>
          <MenuSeparator />
          <MenuItem icon="cancel-01" disabled={!filtered} onClick={() => setView({ ...view, kinds: [], since: "any" })}>
            Clear filters
          </MenuItem>
        </Menu>
      )}
      {deleting && (
        <ConfirmDialog
          key={deleting.id}
          title={`Delete ${deleting.name}?`}
          text={deleteDraftText(deleting)}
          action="Delete"
          onClose={() => setDeleting(undefined)}
          onConfirm={() => {
            const gone = deleting.id;
            setDeleting(undefined);
            void import("../../developer/dev-apps").then((m) => m.removeDevApp(gone)).then(() => window.location.pathname === `/dev/${gone}` && navigate("/chat"), failed);
          }}
        />
      )}
    </>
  );
}
