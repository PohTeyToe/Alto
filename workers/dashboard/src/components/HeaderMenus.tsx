import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useNavigate } from "react-router";
import { notifications, signOut, type CloudNotice } from "../lib/cloud";
import { signIn } from "../lib/sign-in";
import { useAccounts } from "../lib/accounts";
import { appWithBundleId, type InstalledApp } from "../lib/apps";
import { setDefaultHost } from "../lib/live-workers/saved-hosts";
import { grantsOf, requestPermission } from "../lib/permissions";
import { shownName } from "../lib/shown-name";
import { useStoreAccess } from "../lib/catalog";
import { setHomeView, useHomeView } from "../lib/home-view";
import { isIosSafari, isStandalone, promptInstall, usePwa } from "../lib/pwa";
import { openQuickOpen, openSettings } from "../lib/sandbox";
import { IconButton } from "./Button";
import { Tooltip } from "./Tooltip";
import { THEMES, onThemeChanged, setTheme, theme } from "../lib/theme";
import { PRODUCT_NAME, PRODUCT_VERSION } from "../name";
import { Avatar } from "./Avatar";
import { Menu, MenuItem, MenuLabel, MenuSeparator, MenuSub } from "./Menu";
import { SHOW_IOS_HINT } from "./PwaPrompts";
import { HelpGoo, TipsBar } from "./Help";
import { useIsMobile } from "./Panels";
import { Icon } from "./Icon";

/**
 * Search, on Home the View menu and, while Home's tips are on, their lit bulb (components/Help.tsx TipsBar), then the person (the first signed-in account's face or letters and its name, or
 * Guest; a phone's has the face alone) and Alto's menu, laid out as aiellie.apps' is (apps/apps/src/me.tsx): Settings, on Home Help (which lets its actions out from under the account's bar, components/Help.tsx HelpGoo) and Install Alto (Chromium's install dialog, or the iOS hint); the
 * accounts the shell is signed in to, the default one checked; Manage accounts (in Settings) and Sign in or Sign out of
 * the Alto Cloud (where it has a sign-in); the notifications apps sent; and, beside the version, the theme.
 */
export function HeaderMenus({ onHome }: { onHome: boolean }) {
  const { accounts, cloud, saved } = useAccounts();
  const navigate = useNavigate();
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [help, setHelp] = useState(false);
  // A phone's header has fewer bars: Home's View is an item in the account's menu there, which opens the View menu.
  const phone = useIsMobile();
  const [viewing, setViewing] = useState(false);
  const { canInstall } = usePwa();
  const installable = canInstall || (isIosSafari() && !isStandalone());
  const first = accounts[0];
  // Signed in nowhere, the person is a guest.
  const who = first?.label ?? "Guest";
  const shown = useSyncExternalStore(onThemeChanged, theme);
  return (
    <>
      <div className="float-bar flex-none h-8 flex items-center gap-0.5 py-0 px-0.5 rounded-full bg-(color:--bar-surface) [box-shadow:var(--bar-shadow)] data-badge:relative data-badge:after:content-[''] data-badge:after:absolute data-badge:after:top-px data-badge:after:right-px data-badge:after:w-2 data-badge:after:h-2 data-badge:after:rounded-[50%] data-badge:after:bg-badge data-badge:after:[box-shadow:0_0_0_2px_var(--bar-surface)] data-badge:after:pointer-events-none">
        <Tooltip side="bottom" shortcut="mod+k" trigger={<IconButton label="Search" icon="search-01" onClick={openQuickOpen} />}>
          Search
        </Tooltip>
      </div>
      {onHome && !phone && <ViewMenu />}
      {onHome && <TipsBar />}
      {/* The account menu's Help (components/Help.tsx HelpGoo): a bar's size, surface and ink, so its actions are of
         the header's bars, as far apart as they are (6px). The blobs' shadow is the bars' (--kit-shadow-pill), cast
         after the goo runs them together. It has no plus: it lies under the account's bar, at the end its face is at,
         until the menu's Help lets the actions out from under it. */}
      <div className="float-bar flex-none h-8 flex items-center gap-0.5 py-0 px-0.5 rounded-full bg-(color:--bar-surface) [box-shadow:var(--bar-shadow)] data-badge:relative data-badge:after:content-[''] data-badge:after:absolute data-badge:after:top-px data-badge:after:right-px data-badge:after:w-2 data-badge:after:h-2 data-badge:after:rounded-[50%] data-badge:after:bg-badge data-badge:after:[box-shadow:0_0_0_2px_var(--bar-surface)] data-badge:after:pointer-events-none account-bar relative">
        {onHome && (
          <HelpGoo
            open={help}
            onClose={(refocus) => {
              setHelp(false);
              // Escape or a pick: the keyboard goes back to the account's button, as from its menu.
              if (refocus) button.current?.focus();
            }}
          />
        )}
        <Tooltip
          side="bottom"
          trigger={
            // The person's button: their face or letters in the ink, then their name.
            <button
              ref={button}
              className="header-avatar flex items-center gap-2 h-7 py-0 pr-2.5 pl-0.5 border-none rounded-full bg-transparent text-foreground [font-family:inherit] [font-weight:inherit] [font-style:inherit] leading-[inherit] text-ui [transition:background-color_80ms_ease-out] [&_.avatar]:w-6 [&_.avatar]:h-6 [&_.avatar]:border-none [&_.avatar]:bg-foreground [&_.avatar]:text-background [&_.avatar]:text-[length:10px] [&_.bar-words]:max-w-30 [&&.header-avatar]:[&:is(:hover,_[aria-expanded='true'])]:bg-(color:--bar-hover) focus-visible:outline-none focus-visible:[box-shadow:0_0_0_2px_var(--muted)] max-desk:justify-center max-desk:w-7 max-desk:p-0"
              aria-label={first ? `${PRODUCT_NAME} menu: ${first.label}` : `${PRODUCT_NAME} menu: not signed in`}
              aria-haspopup="menu"
              aria-expanded={open}
              onClick={() => setOpen((o) => !o)}
            >
              <Avatar label={who} image={first?.image} text={who.slice(0, 2)} />
              {/* Words in a bar's button, as aiellie.apps' bar has them (packages/ui/src/kit/kit.css .pill.is-words):
                 Alto's name by its mark, Create, the person's name. A long one is cut short. A phone's bars keep the
                 pictures alone. */}
              <span className="bar-words overflow-hidden text-ellipsis whitespace-nowrap max-desk:hidden">{who}</span>
            </button>
          }
        >
          Account
        </Tooltip>
      </div>
      {viewing && onHome && phone && <ViewPopup anchor={button.current} onClose={() => setViewing(false)} />}
      {open && (
        <Menu label={PRODUCT_NAME} anchor={button.current} align="end" width={220} className="header-menu mt-1.5 [&.menu]:z-30 [&.menu]:max-w-[calc(100vw_-_24px)] [&.menu]:max-h-[calc(100dvh_-_72px_-_var(--safe-top))] [&.menu]:p-1.5 [&.menu]:rounded-[var(--kit-menu-radius)] [&.menu]:bg-(color:--kit-glass) [&.menu]:shadow-kit-menu [-webkit-backdrop-filter:var(--kit-menu-blur)] [backdrop-filter:var(--kit-menu-blur)] [scrollbar-width:none] dark:[&.menu]:shadow-kit-menu [&_.menu-item]:gap-1.5 [&_.menu-item]:min-h-[28.57px] [&.header-menu]:[&_.menu-item]:rounded-[12px] [&_.menu-item>svg:first-child]:text-inherit [&_.menu-separator]:my-1 [&_.menu-separator]:mx-2 [&_.menu-label]:text-caption [&_.menu-label]:leading-caption [&_.avatar]:w-5 [&_.avatar]:h-5 [&_.avatar]:border-none [&&.header-menu]:[&_.avatar]:text-[length:10px]" onClose={() => setOpen(false)}>
          <MenuItem icon="settings-01" onClick={() => openSettings()}>
            Settings
          </MenuItem>
          {onHome && phone && (
            <MenuItem icon="filter-horizontal" onClick={() => setViewing(true)}>
              View
            </MenuItem>
          )}
          {onHome && (
            <MenuItem icon="help-circle" onClick={() => setHelp(true)}>
              Help
            </MenuItem>
          )}
          {installable && (
            <MenuItem icon="download-01" onClick={() => (canInstall ? void promptInstall() : void window.dispatchEvent(new Event(SHOW_IOS_HINT)))}>
              Install {PRODUCT_NAME}
            </MenuItem>
          )}
          <MenuSeparator />
          {accounts.length > 0 && (
            <>
              <MenuLabel>Accounts</MenuLabel>
              {/* All are signed in at once: the checked one is the default, where new files go. */}
              {accounts.map((a) => (
                <MenuItem key={a.host} media={<Avatar label={a.label} image={a.image} />} checked={saved?.default === a.host} onClick={() => void setDefaultHost(a.host)}>
                  {a.label}
                </MenuItem>
              ))}
              <MenuSeparator />
            </>
          )}
          <MenuItem icon="user-multiple" onClick={() => openSettings("accounts")}>
            Manage accounts
          </MenuItem>
          {cloud.status === "signed-out" && (
            <MenuItem icon="login-01" onClick={() => void signIn()}>
              Sign in
            </MenuItem>
          )}
          {cloud.status === "signed-in" && (
            <MenuItem icon="logout-01" onClick={() => void signOut()}>
              Sign out
            </MenuItem>
          )}
          <MenuSeparator />
          {cloud.status === "signed-in" && (
            <Notifications
              open={(path) => {
                setOpen(false);
                navigate(path);
              }}
              close={() => setOpen(false)}
            />
          )}
          {/* The version, and the theme beside it. */}
          <div className="menu-foot flex items-center justify-between gap-2 pr-1">
            <MenuLabel>{PRODUCT_NAME} {PRODUCT_VERSION}</MenuLabel>
            {/* Menu items to the arrow keys, but a choice here keeps the menu open, so the change shows under it. */}
            <div className="theme-toggle flex gap-0.5 p-0.5 rounded-full bg-muted [&>button]:grid [&>button]:place-items-center [&>button]:w-7 [&>button]:h-6 [&>button]:p-0 [&>button]:border-none [&>button]:rounded-full [&>button]:bg-transparent [&>button]:text-ink-subtle [&>button:hover]:text-ink [&>button[aria-checked='true']]:bg-popover [&&.theme-toggle]:[&>button[aria-checked='true']]:text-ink [&>button[aria-checked='true']]:[box-shadow:0_0_0_1px_var(--line),0_1px_2px_rgb(0_0_0_/_0.06)] [&>button:focus-visible]:[outline:2px_solid_var(--ring)] [&>button:focus-visible]:outline-offset-1" role="group" aria-label="Theme">
              {THEMES.map((t) => (
                <button
                  key={t.value}
                  type="button"
                  role="menuitemradio"
                  aria-checked={shown === t.value}
                  aria-label={t.label}
                  title={t.label}
                  tabIndex={-1}
                  onClick={() => setTheme(t.value)}
                >
                  <Icon name={t.icon} size={14} />
                </button>
              ))}
            </div>
          </div>
        </Menu>
      )}
    </>
  );
}

const SETS = [
  { value: "library", label: "Library", icon: "library" },
  { value: "store", label: "Store", icon: "store-01" },
] as const;

/**
 * How Home shows its apps (lib/home-view.ts), on Home only, after aiellie.apps' Apps (apps/apps/src/apps.tsx View): one
 * button, a filter, whose menu has a row a setting, each with its choices in a menu beside it: as icons or a list;
 * their order; and their icons' size. Before them, Home's sets, a row each, checked while it is on: a press shows the
 * set in Home's place, and another puts Home back: the library (every app of the person's: Home's, the dock's, and
 * what they took off Home), and for its members the App Store's apps, one at a time. While any of it is other than
 * Home starts with, the button has a dot and the menu ends with Clear filters, which puts it all back.
 */
const SHOWS = [
  { value: "grid", label: "Icons", icon: "grid-view" },
  { value: "list", label: "List", icon: "left-to-right-list-bullet" },
] as const;
/** What Home shows and how, as a menu's rows: its sets, then how its apps show, each with its choices in a menu beside it: for the header's View menu, and Home's own on its ground (pages/Dashboard.tsx). */
export function ViewRows() {
  const view = useHomeView();
  const { sets, sort, size } = view;
  // The store is for its members: for anyone else it isn't offered, nor shown (pages/Dashboard.tsx).
  const store = useStoreAccess();
  return (
    <>
      {SETS.filter((s) => store || s.value !== "store").map((s) => (
        <MenuItem key={s.value} icon={s.icon} checked={sets[0] === s.value} onClick={() => setHomeView({ sets: sets[0] === s.value ? [] : [s.value] })}>
          {s.label}
        </MenuItem>
      ))}
      <MenuSeparator />
      <MenuSub label="Show as" icon="grid-view">
        {SHOWS.map((s) => (
          // Home's own: the other views are icons always.
          <MenuItem key={s.value} icon={s.icon} checked={view.show === s.value} onClick={() => setHomeView({ show: s.value, sets: [] })}>
            {s.label}
          </MenuItem>
        ))}
      </MenuSub>
      <MenuSub label="Sort by" icon="layout-align-left">
        <MenuItem checked={sort === "manual"} onClick={() => setHomeView({ sort: "manual" })}>
          Your order
        </MenuItem>
        <MenuItem checked={sort === "name"} onClick={() => setHomeView({ sort: "name" })}>
          Name
        </MenuItem>
      </MenuSub>
      <MenuSub label="Icon size" icon="layout-align-bottom">
        {(["small", "medium", "large"] as const).map((to) => (
          <MenuItem key={to} checked={size === to} onClick={() => setHomeView({ size: to })}>
            {to[0].toUpperCase() + to.slice(1)}
          </MenuItem>
        ))}
      </MenuSub>
    </>
  );
}
/** Other than Home starts with (lib/home-view.ts): what the View button's dot says, and what Clear filters undoes. */
function useViewChanged() {
  const view = useHomeView();
  return view.sets.length > 0 || view.show !== "grid" || view.sort !== "manual" || view.size !== "medium";
}

/** The View menu itself, from the button it hangs under: its own in the header, or on a phone the account's. */
function ViewPopup({ anchor, onClose }: { anchor: HTMLElement | null; onClose: () => void }) {
  const changed = useViewChanged();
  return (
    <Menu label="View" anchor={anchor} align="end" width={200} className="header-menu mt-1.5 [&.menu]:z-30 [&.menu]:max-w-[calc(100vw_-_24px)] [&.menu]:max-h-[calc(100dvh_-_72px_-_var(--safe-top))] [&.menu]:p-1.5 [&.menu]:rounded-[var(--kit-menu-radius)] [&.menu]:bg-(color:--kit-glass) [&.menu]:shadow-kit-menu [-webkit-backdrop-filter:var(--kit-menu-blur)] [backdrop-filter:var(--kit-menu-blur)] [scrollbar-width:none] dark:[&.menu]:shadow-kit-menu [&_.menu-item]:gap-1.5 [&_.menu-item]:min-h-[28.57px] [&.header-menu]:[&_.menu-item]:rounded-[12px] [&_.menu-item>svg:first-child]:text-inherit [&_.menu-separator]:my-1 [&_.menu-separator]:mx-2 [&_.menu-label]:text-caption [&_.menu-label]:leading-caption [&_.avatar]:w-5 [&_.avatar]:h-5 [&_.avatar]:border-none [&&.header-menu]:[&_.avatar]:text-[length:10px]" onClose={onClose}>
      <ViewRows />
      <MenuSeparator />
      <MenuItem icon="cancel-01" disabled={!changed} onClick={() => setHomeView({ sets: [], show: "grid", sort: "manual", size: "medium" })}>
        Clear filters
      </MenuItem>
    </Menu>
  );
}

function ViewMenu() {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const changed = useViewChanged();
  return (
    <div className="float-bar flex-none h-8 flex items-center gap-0.5 py-0 px-0.5 rounded-full bg-(color:--bar-surface) [box-shadow:var(--bar-shadow)] data-badge:relative data-badge:after:content-[''] data-badge:after:absolute data-badge:after:top-px data-badge:after:right-px data-badge:after:w-2 data-badge:after:h-2 data-badge:after:rounded-[50%] data-badge:after:bg-badge data-badge:after:[box-shadow:0_0_0_2px_var(--bar-surface)] data-badge:after:pointer-events-none" data-badge={changed ? "" : undefined}>
      <Tooltip side="bottom" trigger={<IconButton label={changed ? "View: filters on" : "View"} icon="filter-horizontal" aria-haspopup="menu" aria-expanded={!!anchor} onClick={(e) => setAnchor(anchor ? null : e.currentTarget)} />}>
        View
      </Tooltip>
      {anchor && <ViewPopup anchor={anchor} onClose={() => setAnchor(null)} />}
    </div>
  );
}

/**
 * The cloud's notifications to the person: what apps sent them (alto.notify()), and Alto's own, each under the name
 * of the app it is from. One with a path (a file filling up, an app's notice) opens it when tapped. An app that lists
 * "notifications" in alto.apis and was never asked is asked from its newest notice here (src/lib/push.ts). None (or
 * still loading): no section at all.
 */
function Notifications({ open, close }: { open: (path: string) => void; close: () => void }) {
  const [notes, setNotes] = useState<(CloudNotice & { appName?: string; ask?: InstalledApp })[] | null>(null);
  useEffect(() => {
    void notifications()
      .then(async (list) => {
        const asked = new Set<string>();
        const out = [];
        for (const n of list.slice(0, 8)) {
          const app = await appWithBundleId(n.app).catch(() => undefined);
          const ask = app?.apis?.includes("notifications") && !asked.has(n.app) && !(await grantsOf(n.app).catch(() => ({}) as Record<string, string>))["notifications"] ? app : undefined;
          asked.add(n.app);
          out.push({ ...n, appName: app?.name, ...(ask ? { ask } : {}) });
        }
        return out;
      })
      .then(setNotes, () => setNotes([]));
  }, []);
  if (!notes?.length) return null;
  return (
    <>
      <MenuLabel>Notifications</MenuLabel>
      <div className="header-menu-notes py-0 px-2">
        <ul className="account-notes mt-0 mx-0 mb-1.5 p-0 list-none grid gap-1.5 [&_li]:grid [&_span]:text-muted-foreground [&_span]:text-caption">
          {notes.map((n) => {
            const text = (
              <>
                {n.appName && <span>{shownName(n.appName)}</span>}
                <strong>{n.title}</strong>
                {n.body && <span>{n.body}</span>}
              </>
            );
            return (
              <li key={`${n.at}-${n.title}`}>
                {n.path ? (
                  // A notice that opens its file: the whole notice is the button.
                  <button type="button" className="account-note-open grid h-auto p-0 border-0 [background:none] text-inherit [font-family:inherit] text-[length:inherit] [font-weight:inherit] [font-style:inherit] leading-[inherit] text-start whitespace-normal cursor-pointer" onClick={() => open(n.path!)}>
                    {text}
                  </button>
                ) : (
                  text
                )}
                {n.ask && (
                  // An app's ask to push its notices, under its newest notice.
                  <button
                    type="button"
                    className="account-note-allow justify-self-start h-auto mt-0.5 p-0 border-0 [background:none] text-[var(--accent,inherit)] text-caption underline cursor-pointer"
                    onClick={() => {
                      close();
                      void requestPermission(n.ask!, "notifications");
                    }}
                  >
                    Allow notifications from {shownName(n.ask.name)}…
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </div>
      <MenuSeparator />
    </>
  );
}
