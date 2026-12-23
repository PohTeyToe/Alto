import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { Sidebar, SidebarAccount, SidebarItem, SidebarSection } from "alto-ui/kit/sidebar";
import { useAccounts } from "../lib/accounts";
import { deleteChat, listChats, type Chat } from "../lib/chats";
import { listDevApps, onDevAppsChanged, type DevAppSummary } from "../lib/dev-store";
import { openHomeFile } from "../lib/files";
import { setHomeView, useHomeView } from "../lib/home-view";
import { openQuickOpen } from "../lib/sandbox";
import { say } from "../lib/say";
import { signIn } from "../lib/sign-in";
import { useFiles } from "../lib/use-files";
import { useKept } from "../lib/use-kept";
import { useOpenApp } from "../lib/use-open-app";
import { PRODUCT_NAME, PRODUCT_VERSION } from "../name";
import { activeAppId } from "../pages/AppView";
import { AgentDots } from "./AgentDots";
import { AppIcon } from "./AppIcon";
import { Avatar } from "./Avatar";
import { Button, IconButton } from "./Button";
import { AltoMenu, ViewMenu } from "./HeaderMenus";
import { useHelp } from "./Help";
import { HistoryButtons } from "./HistoryButtons";
import { Icon } from "./Icon";
import { FileGlyph } from "./Glyph";
import { useAddMenu } from "./NewApp";
import { PanelSheet, Split, useLeftPanelOnPage } from "./Panels";
import { SHOW_IOS_HINT } from "./PwaPrompts";
import { flatBar } from "./looks";

/** Its width when it opens, its smallest and its largest: Agentbase's, in px, as the shell's rem is 14. */
const SIZE = ["288px", "192px", "448px"] as const;
/** As long as the panel takes to close (Panels.tsx), so what is in it goes only after it has. */
const CLOSING = 200;
/** The most Recents has: Search has them all. */
const RECENTS = 20;

/**
 * Alto's sidebar, in a left panel along the window's start: whether it is open, kept for this device. On a `phone` it is
 * a sheet instead, over every page but an open app, which has the whole of it, and going anywhere puts it away, as does
 * what acts on the page under it: Tips, a pick in View, the iOS install hint. ⌘B or Ctrl+B opens and closes it, but on a
 * page with a left panel of its own (Developer), which has the key.
 */
export function useNavSidebar(phone: boolean) {
  const { pathname, key } = useLocation();
  const [kept, set] = useKept("alto:nav-sidebar", true);
  const [up, setUp] = useState(false);
  const shown = !phone || !activeAppId(pathname);
  const hasKey = !useLeftPanelOnPage();
  const view = useHomeView();
  useEffect(() => setUp(false), [key, phone, view]);
  useEffect(() => {
    const away = () => setUp(false);
    window.addEventListener(SHOW_IOS_HINT, away);
    return () => window.removeEventListener(SHOW_IOS_HINT, away);
  }, []);
  const toggle = () => (phone ? setUp((was) => !was) : set((was) => !was));
  useEffect(() => {
    if (!shown || !hasKey) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key?.toLowerCase() !== "b" || !(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.defaultPrevented) return;
      if (document.querySelector("dialog:modal")) return;
      e.preventDefault();
      if (!e.repeat) toggle();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });
  // The toggle is in the sidebar while that is open and in the header while it isn't: the one pressed goes, so the other has the focus.
  const open = !phone && kept;
  const pressed = useRef(false);
  const press = () => {
    pressed.current = !phone;
    toggle();
  };
  useEffect(() => {
    if (pressed.current) document.querySelector<HTMLElement>(`${open ? ".nav-sidebar" : ".header"} .nav-toggle`)?.focus();
    pressed.current = false;
  }, [open]);
  return { shown, hasKey, phone, open, sheet: phone && up, set, setSheet: setUp, press };
}

/** The sidebar's toggle: at the header's start, or at the end of the sidebar's top while it is open. */
export function NavToggle({ nav: { open, hasKey, press } }: { nav: ReturnType<typeof useNavSidebar> }) {
  const label = `${open ? "Hide" : "Show"} sidebar`;
  return <IconButton className="nav-toggle" label={label} tip={label} shortcut={hasKey ? "mod+b" : undefined} icon={open ? "sidebar-left" : "layout-align-left"} onClick={press} />;
}

// The kit's sidebar (alto-ui/kit/sidebar.css) in the shell: its type, its hairline, and the shell's own icons and faces at the kit's sizes.
const navLook = "nav-sidebar flex-1 min-h-0 text-ui leading-ui [--icon:16px] [&_.sidebar-name>span]:overflow-visible! [&_.sidebar-foot]:[--line:var(--border)] [&_.icon-tile]:rounded-xs [&_.sidebar-account>.avatar]:w-5 [&_.sidebar-account>.avatar]:h-5 [&_.sidebar-account>.avatar]:border-none [&_.sidebar-account>.avatar]:bg-foreground [&_.sidebar-account>.avatar]:text-background [&_.sidebar-account>.avatar]:text-[length:9px]";

/**
 * The header and the page (`children`) with the sidebar in a left panel beside them (Panels.tsx Split). While it is open
 * its top has what the header's start has while it is closed: Back and Forward, and its toggle.
 */
export function WithNavSidebar({ nav, onHome, children }: { nav: ReturnType<typeof useNavSidebar>; onHome: boolean; children: ReactNode }) {
  const { phone, open, sheet, set, setSheet } = nav;
  const [there, setThere] = useState(open);
  if (open && !there) setThere(true);
  useEffect(() => {
    if (open) return;
    const gone = setTimeout(() => setThere(false), CLOSING);
    return () => clearTimeout(gone);
  }, [open]);
  return (
    <>
      <Split
        id="nav"
        size={SIZE}
        open={open}
        onOpenChange={(next) => !phone && set(next)}
        side={
          <div className={`${navLook} flex flex-col pt-[var(--safe-top)] pb-[var(--safe-bottom)] pl-[var(--safe-left)]`}>
            {there && (
              <>
                <div className="flex-none flex items-center justify-between h-10 px-2">
                  <HistoryButtons flat />
                  <div className={flatBar}>
                    <NavToggle nav={nav} />
                  </div>
                </div>
                <Places onHome={onHome} />
              </>
            )}
          </div>
        }
      >
        {children}
      </Split>
      {phone && (
        <PanelSheet
          side="left"
          label="Sidebar"
          header={<HomeLink onPick={() => setSheet(false)} />}
          close={
            <>
              <SearchButton onPick={() => setSheet(false)} />
              <IconButton icon="cancel-01" label="Hide sidebar" onClick={() => setSheet(false)} />
            </>
          }
          open={sheet}
          onClose={() => setSheet(false)}
        >
          <div
            className={`${navLook} [&_.sidebar-foot:not(:has(.sidebar-account))]:border-t-0!`}
            onClick={(e) => {
              // A pick puts the sheet away, also one of the page that shows.
              if ((e.target as Element).closest(".sidebar-item > :is(a, button), .sidebar-foot button:not(.sidebar-account)")) setSheet(false);
            }}
          >
            <Places onHome={onHome} sheet />
          </div>
        </PanelSheet>
      )}
    </>
  );
}

/**
 * What is in it, laid out as Agentbase's: Alto's name and version, which open Home, with Search; Create and the pages;
 * under them Recents, the files the person had open last, the newest first; then Trash; and at its foot the person, over
 * Alto's menu. In a phone's `sheet`, whose header has the name and Search; signed out, its foot is Create and Log in,
 * each as wide as the sheet, as the landing page's menu has them.
 */
function Places({ onHome, sheet }: { onHome: boolean; sheet?: boolean }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { goFromHere } = useOpenApp(failed);
  const add = useAddMenu();
  const signedOut = useAccounts().cloud.status === "signed-out";
  const start = sheet && signedOut;
  const tree = useFiles();
  // The apps being made, and the conversations with the assistant that have a name: read again as the person moves about.
  const [drafts, setDrafts] = useState<DevAppSummary[]>([]);
  useEffect(() => {
    const read = () => void listDevApps().then(setDrafts, () => {});
    read();
    return onDevAppsChanged(read);
  }, []);
  const [chats, setChats] = useState<Chat[]>([]);
  const readChats = () => void listChats().then(setChats, () => {});
  useEffect(readChats, [pathname]);
  const recents = useMemo(
    () =>
      [
        ...(tree && !(tree instanceof Error) ? tree.files : [])// Not an app's home file, as its host says or this device knew before it did.
          .flatMap((file) => (file.at && !file.home && !file.liveFile?.home ? [{ kind: "file" as const, at: file.at, file }] : [])),
        ...drafts.map((draft) => ({ kind: "draft" as const, at: draft.updatedAt, draft })),
        ...chats.flatMap((chat) => (chat.title ? [{ kind: "chat" as const, at: chat.at, chat }] : [])),
      ]
        .sort((a, b) => b.at - a.at)
        .slice(0, RECENTS),
    [tree, drafts, chats],
  );
  const tab = activeAppId(pathname);

  // A link, so it opens in a new browser tab as one does.
  const to = (href: string) => ({
    href,
    onClick: (e: MouseEvent) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      navigate(href);
    },
  });
  return (
    <Sidebar
      label={PRODUCT_NAME}
      name={
        !sheet && (
          <HomeLink>
            <span className="self-start -ml-0.5 pt-0.5 text-[length:9px] leading-[9px] font-normal text-kit-ink-2">V{PRODUCT_VERSION}</span>
          </HomeLink>
        )
      }
      end={!sheet && <SearchButton />}
      nav={
        <>
          {/* The New app dialog, as the header's Create opens it. Not over the foot's own Create. */}
          {!start && (
            <SidebarItem media={<Icon name="add-01" />} onClick={add.start}>
              Create
            </SidebarItem>
          )}
          {/* A new conversation with the assistant, which makes apps: the agent's two dots. One already begun is a row of Recents. */}
          <SidebarItem media={<AgentDots />} selected={pathname === "/dev/chat"} {...to("/dev/chat")}>
            Chat
          </SidebarItem>
          <SidebarItem media={<Icon name="robot-01" />} selected={pathname === "/agents" || pathname.startsWith("/agents/")} {...to("/agents")}>
            Agents
          </SidebarItem>
          <SidebarItem media={<Icon name="library" />} selected={pathname === "/library" || pathname.startsWith("/library/")} {...to("/library")}>
            Library
          </SidebarItem>
          <SidebarItem media={<Icon name="discover-circle" />} selected={pathname === "/explore"} {...to("/explore")}>
            Explore
          </SidebarItem>
        </>
      }
      last={
        <SidebarItem media={<Icon name="delete-02" />} selected={pathname === "/trash"} {...to("/trash")}>
          Trash
        </SidebarItem>
      }
      foot={
        start ? (
          <div className="flex flex-col gap-2 p-2">
            <Button className={wide} onClick={add.start}>
              Create
            </Button>
            <Button className={`${wide} bg-transparent! text-foreground! [box-shadow:inset_0_0_0_1px_var(--border)] hover:bg-hover!`} onClick={() => signIn()}>
              Log in
            </Button>
          </div>
        ) : (
          <Person onHome={onHome} />
        )
      }
    >
      <SidebarSection label="Recents">
        {/* The files opened on this device are all in the first answer. */}
        {tree && !(tree instanceof Error) && recents.length === 0 && <p className="m-0 py-1.5 px-2.5 text-kit-ink-2">Nothing yet.</p>}
        {/* Each by its picture, as Browse draws them (Glyph.tsx): a file is a page with its app's icon on the corner, a draft its app's icon, a chat the agent's dots. */}
        {recents.map((r) =>
          r.kind === "file" ? (
            <SidebarItem key={r.file.key} media={<FileGlyph app={r.file.app} size={16} />} selected={!!tab && r.file.liveFile?.id === tab} onClick={() => void openHomeFile(r.file).then(goFromHere(), failed)}>
              {r.file.title}
            </SidebarItem>
          ) : r.kind === "draft" ? (
            <SidebarItem key={r.draft.id} media={<AppIcon name={r.draft.name} icon={r.draft.icon} appKey={r.draft.id} />} selected={pathname === `/dev/${r.draft.id}`} {...to(`/dev/${r.draft.id}`)}>
              {r.draft.name}
            </SidebarItem>
          ) : (
            <SidebarItem
              key={r.chat.id}
              media={<AgentDots />}
              selected={pathname === `/dev/chat/${r.chat.id}`}
              {...to(`/dev/chat/${r.chat.id}`)}
              end={
                <IconButton
                  size="sm"
                  icon="delete-02"
                  label={`Delete chat: ${r.chat.title}`}
                  tip="Delete chat"
                  onClick={() =>
                    void deleteChat(r.chat.id).then(() => {
                      readChats();
                      // The one on screen is gone: a new one in its place.
                      if (window.location.pathname === `/dev/chat/${r.chat.id}`) navigate("/dev/chat");
                    }, failed)
                  }
                />
              }
            >
              {r.chat.title}
            </SidebarItem>
          ),
        )}
      </SidebarSection>
    </Sidebar>
  );
}

/** A button as wide as the sheet and 44px high: the foot's Create and Log in. */
const wide = "w-full h-11! text-body! font-medium!";

/** Alto's name, which is the way Home: Home itself, not a set from its View menu in its place. Its words start where the rows' icons do. `children`: after it. `onPick`: also puts a phone's sheet away. */
function HomeLink({ onPick, children }: { onPick?: () => void; children?: ReactNode }) {
  const home = useLocation().pathname === "/";
  return (
    <Link
      to="/"
      // Home already: no second step of history for it.
      replace={home}
      aria-label={`${PRODUCT_NAME}: Home`}
      className="home-link inline-flex items-center gap-1.5 [.sidebar-name_&]:-ml-2.5 py-1 px-2.5 rounded-[14px] text-inherit text-[length:16px] font-book no-underline leading-6 [transition:background-color_80ms_ease-out] hover:bg-[color-mix(in_srgb,var(--kit-hover)_70%,transparent)] focus-visible:[outline:2px_solid_var(--ring)]"
      onClick={() => {
        setHomeView({ sets: [] });
        onPick?.();
      }}
    >
      {PRODUCT_NAME}
      {children}
    </Link>
  );
}

/** Search, as the header's. `onPick`: also puts a phone's sheet away. */
const SearchButton = ({ onPick }: { onPick?: () => void }) => (
  <div className={flatBar}>
    <IconButton label="Search" tip="Search" shortcut="mod+k" icon="search-01" onClick={() => (onPick?.(), openQuickOpen())} />
  </div>
);

const failed = (e: unknown) => say(e instanceof Error ? e.message : String(e), true);

/** The person: the first signed-in account's face and name, or a guest's. A press opens Alto's menu over it, as the header's face does: on Home its View opens the View menu, and Help is rows beside it. */
function Person({ onHome }: { onHome: boolean }) {
  const first = useAccounts().accounts[0];
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState<"alto" | "view" | null>(null);
  const help = useHelp();
  const who = first?.label ?? "Guest";
  return (
    <>
      <SidebarAccount
        ref={button}
        name={who}
        detail={first ? undefined : "Not signed in"}
        media={<Avatar label={who} image={first?.image} text={who.slice(0, 2)} />}
        aria-label={first ? `${PRODUCT_NAME} menu: ${who}` : `${PRODUCT_NAME} menu: not signed in`}
        aria-haspopup="menu"
        aria-expanded={open !== null}
        onClick={() => setOpen((o) => (o ? null : "alto"))}
      />
      {open === "view" && <ViewMenu anchor={button.current} align="start" onClose={() => setOpen(null)} />}
      {open === "alto" && <AltoMenu anchor={button.current} align="start" onHome={onHome} onClose={() => setOpen(null)} onView={() => setOpen("view")} help={help.actions} />}
      {help.video}
    </>
  );
}
