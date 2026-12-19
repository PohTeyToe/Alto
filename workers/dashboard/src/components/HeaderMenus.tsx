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
import { Menu, MenuItem, MenuLabel, MenuSeparator } from "./Menu";
import { SHOW_IOS_HINT } from "./PwaPrompts";
import { Icon } from "./Icon";

/**
 * Search, on Home the View menu, then the person (the first signed-in account's face or letters and its name, or
 * Guest; a phone's has the face alone) and Alto's menu, laid out as aiellie.apps' is (apps/apps/src/me.tsx): Settings and Install Alto (Chromium's install dialog, or the iOS hint); the
 * accounts the shell is signed in to, the default one checked; Manage accounts (in Settings) and Sign in or Sign out of
 * the Alto Cloud (where it has a sign-in); the notifications apps sent; and, beside the version, the theme.
 */
export function HeaderMenus({ onHome }: { onHome: boolean }) {
  const { accounts, cloud, saved } = useAccounts();
  const navigate = useNavigate();
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const { canInstall } = usePwa();
  const installable = canInstall || (isIosSafari() && !isStandalone());
  const first = accounts[0];
  // Signed in nowhere, the person is a guest.
  const who = first?.label ?? "Guest";
  const shown = useSyncExternalStore(onThemeChanged, theme);

  return (
    <>
      <div className="float-bar float-end">
        <Tooltip side="bottom" shortcut="mod+k" trigger={<IconButton label="Search" icon="search-01" onClick={openQuickOpen} />}>
          Search
        </Tooltip>
      </div>
      {onHome && <ViewMenu />}
      <div className="float-bar">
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
              <span className="bar-words">{who}</span>
            </button>
          }
        >
          Account
        </Tooltip>
      </div>
      {open && (
        <Menu label={PRODUCT_NAME} anchor={button.current} align="end" width={220} className="header-menu" onClose={() => setOpen(false)}>
          <MenuItem icon="settings-01" onClick={() => openSettings()}>
            Settings
          </MenuItem>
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

/**
 * How Home shows its apps (lib/home-view.ts), on Home only, after aiellie.apps' Apps (apps/apps/src/apps.tsx View): as
 * icons or a list; or any of three sets, which can be on together: the library (every app of the person's, the dock's
 * too), for its members the App Store's apps, and Developer's (the repository's apps the store doesn't list yet, and
 * the person's drafts); their order; and their icons' size. The button has the picture of how they are shown now.
 */
const SHOWS = [
  { value: "grid", label: "Icons", icon: "grid-view" },
  { value: "list", label: "List", icon: "left-to-right-list-bullet" },
] as const;
const SETS = [
  { value: "library", label: "Library", icon: "library" },
  { value: "store", label: "Store", icon: "store-01" },
  { value: "developer", label: "Developer", icon: "source-code" },
] as const;
function ViewMenu() {
  const view = useHomeView();
  const { sort, size } = view;
  // The store is for its members: for anyone else it isn't offered, nor shown (pages/Dashboard.tsx).
  const store = useStoreAccess();
  const offered = SETS.filter((s) => store || s.value !== "store");
  const on = offered.filter((s) => view.sets.includes(s.value));
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  return (
    <div className="float-bar">
      <Tooltip side="bottom" trigger={<IconButton label="View" icon={(on[0] ?? SHOWS.find((s) => s.value === view.show)!).icon} aria-haspopup="menu" aria-expanded={!!anchor} onClick={(e) => setAnchor(anchor ? null : e.currentTarget)} />}>
        View
      </Tooltip>
      {anchor && (
        <Menu label="View" anchor={anchor} align="end" width={200} className="header-menu" onClose={() => setAnchor(null)}>
          <MenuLabel>Show as</MenuLabel>
          {SHOWS.map((s) => (
            <MenuItem key={s.value} icon={s.icon} checked={!on.length && view.show === s.value} onClick={() => setHomeView({ show: s.value, sets: [] })}>
              {s.label}
            </MenuItem>
          ))}
          <MenuSeparator />
          {/* Any of them, together: the menu stays open for the next. */}
          <MenuLabel>Show all of</MenuLabel>
          {offered.map((s) => (
            <MenuItem key={s.value} icon={s.icon} checked={on.includes(s)} keepOpen onClick={() => setHomeView({ sets: on.includes(s) ? view.sets.filter((set) => set !== s.value) : [...view.sets, s.value] })}>
              {s.label}
            </MenuItem>
          ))}
          <MenuSeparator />
          <MenuLabel>Sort by</MenuLabel>
          <MenuItem checked={sort === "manual"} onClick={() => setHomeView({ sort: "manual" })}>
            Your order
          </MenuItem>
          <MenuItem checked={sort === "name"} onClick={() => setHomeView({ sort: "name" })}>
            Name
          </MenuItem>
          <MenuSeparator />
          <MenuLabel>Icon size</MenuLabel>
          {(["small", "medium", "large"] as const).map((to) => (
            <MenuItem key={to} checked={size === to} onClick={() => setHomeView({ size: to })}>
              {to[0].toUpperCase() + to.slice(1)}
            </MenuItem>
          ))}
        </Menu>
      )}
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
