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
      <div className="float-bar flex-none h-8 flex items-center gap-0.5 py-0 px-0.5 rounded-full bg-(color:--bar-surface) [box-shadow:var(--bar-shadow)] data-badge:relative data-badge:after:content-[''] data-badge:after:absolute data-badge:after:top-px data-badge:after:right-px data-badge:after:w-2 data-badge:after:h-2 data-badge:after:rounded-[50%] data-badge:after:bg-badge data-badge:after:[box-shadow:0_0_0_2px_var(--bar-surface)] data-badge:after:pointer-events-none account-bar">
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
            <button
              ref={button}
              className="header-avatar"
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
        <Menu label={PRODUCT_NAME} anchor={button.current} align="end" width={220} className="header-menu" onClose={() => setOpen(false)}>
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
          <div className="menu-foot">
            <MenuLabel>{PRODUCT_NAME} {PRODUCT_VERSION}</MenuLabel>
            {/* Menu items to the arrow keys, but a choice here keeps the menu open, so the change shows under it. */}
            <div className="theme-toggle" role="group" aria-label="Theme">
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
    <Menu label="View" anchor={anchor} align="end" width={200} className="header-menu" onClose={onClose}>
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
      <div className="header-menu-notes">
        <ul className="account-notes">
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
                  <button type="button" className="account-note-open" onClick={() => open(n.path!)}>
                    {text}
                  </button>
                ) : (
                  text
                )}
                {n.ask && (
                  <button
                    type="button"
                    className="account-note-allow"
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
