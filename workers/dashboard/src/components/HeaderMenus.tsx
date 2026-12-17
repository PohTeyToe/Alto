import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useNavigate } from "react-router";
import { notifications, signOut, type CloudNotice } from "../lib/cloud";
import { signIn } from "../lib/sign-in";
import { useAccounts } from "../lib/accounts";
import { appWithBundleId, type InstalledApp } from "../lib/apps";
import { setDefaultHost } from "../lib/live-workers/saved-hosts";
import { grantsOf, requestPermission } from "../lib/permissions";
import { shownName } from "../lib/shown-name";
import { isIosSafari, isStandalone, promptInstall, usePwa } from "../lib/pwa";
import { openQuickOpen, openSettings } from "../lib/sandbox";
import { IconButton } from "./Button";
import { Tooltip } from "./Tooltip";
import { onThemeChanged, setTheme, theme, type Theme } from "../lib/theme";
import { PRODUCT_NAME, PRODUCT_VERSION } from "../name";
import { Avatar } from "./Avatar";
import { Menu, MenuItem, MenuLabel, MenuSeparator, MenuSub } from "./Menu";
import { SHOW_IOS_HINT } from "./PwaPrompts";
import { Icon, type IconName } from "./Icon";

/**
 * Search, then the person's avatar (the first signed-in account's face, or a blank one) and
 * appOS's menu: Accounts (those the shell is signed in to, the default one checked, and Manage accounts, in Settings), the
 * notifications apps sent, Install appOS (Chromium's install dialog, or the
 * iOS hint), Settings, Sign in or Sign out of the appOS Cloud (where it has a sign-in), and, beside the version, the theme.
 */
export function HeaderMenus() {
  const { accounts, cloud, saved } = useAccounts();
  const navigate = useNavigate();
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const { canInstall } = usePwa();
  const installable = canInstall || (isIosSafari() && !isStandalone());
  const first = accounts[0];
  const shown = useSyncExternalStore(onThemeChanged, theme);

  return (
    <>
      <div className="float-bar">
        <Tooltip side="bottom" shortcut="mod+k" trigger={<IconButton label="Search" icon="search-01" onClick={openQuickOpen} />}>
          Search
        </Tooltip>
      </div>
      <div className="float-bar">
        <button
          ref={button}
          className="header-avatar"
          aria-label={first ? `${PRODUCT_NAME} menu: ${first.label}` : `${PRODUCT_NAME} menu: not signed in`}
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          {first ? (
            <Avatar label={first.label} image={first.image} />
          ) : (
            <span className="avatar" aria-hidden>
              <Icon name="user" />
            </span>
          )}
        </button>
      </div>
      {open && (
        <Menu label={PRODUCT_NAME} anchor={button.current} align="end" width={300} className="header-menu" onClose={() => setOpen(false)}>
          {accounts.length === 0 ? (
            <MenuItem description="Not signed in" onClick={() => openSettings("accounts")}>
              Manage accounts
            </MenuItem>
          ) : (
            <MenuSub
              label="Accounts"
              media={
                <span className="avatar-stack" aria-hidden>
                  {accounts.slice(0, 3).map((a) => (
                    <Avatar key={a.host} label={a.label} image={a.image} small />
                  ))}
                </span>
              }
              description={accounts.length === 1 ? accounts[0].label : `${accounts.length} accounts`}
            >
              {/* All are signed in at once: the checked one is the default, where new files go. */}
              {accounts.map((a) => (
                <MenuItem
                  key={a.host}
                  media={<Avatar label={a.label} image={a.image} small />}
                  description={a.hostLabel}
                  checked={saved?.default === a.host}
                  onClick={() => void setDefaultHost(a.host)}
                >
                  {a.label}
                </MenuItem>
              ))}
              <MenuSeparator />
              <MenuItem onClick={() => openSettings("accounts")}>
                Manage accounts
              </MenuItem>
            </MenuSub>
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
          {installable && (
            <MenuItem onClick={() => (canInstall ? void promptInstall() : void window.dispatchEvent(new Event(SHOW_IOS_HINT)))}>
              Install {PRODUCT_NAME}
            </MenuItem>
          )}
          <MenuItem onClick={() => openSettings()}>Settings</MenuItem>
          {cloud.status === "signed-out" && <MenuItem onClick={() => void signIn()}>Sign in</MenuItem>}
          {cloud.status === "signed-in" && <MenuItem onClick={() => void signOut()}>Sign out</MenuItem>}
          <MenuSeparator />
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

/** The shell's theme, kept on this browser (src/lib/theme.ts). System follows the device. */
const THEMES: { value: Theme; label: string; icon: IconName }[] = [
  { value: "light", label: "Light", icon: "sun-03" },
  { value: "dark", label: "Dark", icon: "moon-02" },
  { value: "system", label: "System", icon: "computer" },
];

/**
 * The cloud's notifications to the person: what apps sent them (appos.notify()), and appOS's own, each under the name
 * of the app it is from. One with a path (a file filling up, an app's notice) opens it when tapped. An app that lists
 * "notifications" in appos.apis and was never asked is asked from its newest notice here (src/lib/push.ts). None (or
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
