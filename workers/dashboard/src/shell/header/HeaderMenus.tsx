import { useEffect, useRef, useState, useSyncExternalStore, type ComponentProps } from "react";
import { useNavigate } from "react-router";
import { isUnread, notifications, sawNotice, signOutPressed, type CloudNotice } from "../../lib/cloud";
import { signIn } from "../../account/sign-in/sign-in";
import { useAccounts, useCloudSignIn } from "../../account/identity/host-accounts";
import { appWithBundleId, type InstalledApp } from "../../lib/apps";
import { setDefaultHost } from "../../runtime/live-workers/saved-hosts";
import { CLOUD } from "../../lib/live-workers/model";
import { grantsOf, requestPermission } from "../../runtime/permissions/permissions";
import { shownName } from "../../lib/shown-name";
import { useUpdate } from "../../apps/updates/update";
import { openSettings } from "../settings/open";
import { THEMES, onThemeChanged, setTheme, theme } from "../../lib/theme";
import { PRODUCT_NAME, PRODUCT_VERSION, SOURCE } from "../../name";
import { Icon as KitIcon } from "alto-ui/kit/icons";
import { GithubLogo } from "alto-ui/kit/logos";
import { Avatar } from "../../components/Avatar";
import { Menu, MenuChoices, MenuItem, MenuLabel, MenuSeparator, MenuSub, MenuWords } from "../../components/Menu";
import type { GooeyAction } from "./GooeyPlus";
import { useHelp } from "../../components/Help";
import { Icon } from "../../components/Icon";
import { waited } from "../../lib/stale-chunks";

/** A guest's picture, beside the words Sign in: a figure in the ink. An avatar to the sidebar's foot, which lays one out (alto-ui/kit/sidebar.css). */
export const GuestFigure = ({ size = 20 }: { size?: number }) => (
  <span className="avatar guest-figure grid flex-none place-items-center rounded-full bg-foreground text-background" style={{ width: size, height: size }} aria-hidden>
    <Icon name="user" size={12} />
  </span>
);

/**
 * The person, in the bottom left corner of the shell's own pages (Layout.tsx), across from the assistant's face and as
 * high; a new tab's page has it itself (shell/tabs/NewTabPane.tsx). The first signed-in account's face or
 * letters and its name, or a guest's figure and the words Sign in, in a pill as the Pages app's faces and Share are (apps/pages/src/styles.css .pill.share), level with the face's middle. It opens Alto's menu over it,
 * which for a guest begins with Sign in. `away`: faded out, since something else has the corner, above all the open sidebar, whose foot has the same button. `className`: its place, on itself, so that nothing of it is in the way while `away`.
 */
export function AccountButton({ away, onHome, className }: { away: boolean; onHome: boolean; className: string }) {
  const { accounts, cloud } = useAccounts();
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  // The tips are Home's.
  const help = useHelp({ tips: onHome });
  const first = accounts[0];
  if (!first && cloud.status === "loading") return null;
  // Signed in nowhere, the person is a guest, unless that couldn't be read just now.
  const guest = !first && cloud.status === "signed-out";
  const who = first?.label ?? "Account";
  return (
    <div className={`${className} w-max flex items-center h-8 my-1 px-[3px] rounded-full bg-kit-surface shadow-kit-pill motion-safe:[transition:opacity_150ms_ease-out,visibility_150ms] ${away ? "opacity-0 invisible" : ""}`} inert={away}>
      <button
        ref={button}
        type="button"
        // A finger has the pill and a little around it to press.
        className="account-button relative after:absolute after:-inset-[7px] after:content-[''] flex items-center gap-[7px] h-[26px] max-w-50 py-0 pl-0.5 pr-2.5 border-0 rounded-full bg-transparent text-ink text-ui leading-ui [font-family:inherit] font-normal outline-none [transition:background-color_80ms_ease-out] [&:is(:hover,:focus-visible,[aria-expanded='true'])]:bg-kit-hover [&>.avatar]:size-[22px] [&>.avatar]:border-none [&>.avatar]:bg-foreground [&>.avatar]:text-background [&>.avatar]:text-[length:10px]"
        aria-label={guest ? `Sign in: ${PRODUCT_NAME} menu` : `${PRODUCT_NAME} menu: ${isUnread(cloud) && !first ? "can't check your sign-in" : who}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        {guest ? <GuestFigure size={22} /> : <Avatar label={who} image={first?.image} text={who.slice(0, 2)} />}
        <span className="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">{guest ? "Sign in" : who}</span>
      </button>
      {open && !away && <AltoMenu anchor={button.current} side="top" align="start" onClose={() => setOpen(false)} help={help.actions} />}
      {help.video}
    </div>
  );
}

/**
 * Alto's menu, laid out after aiellie.apps' (apps/apps/src/me.tsx): in one section the accounts the shell is signed in
 * to, the default one checked, Sign in to the Alto Cloud while signed out of it, Manage accounts (in Settings), and Sign out
 * of it; then Reload to update (while a new version waits), Settings, and Help, a menu beside this one with `help`'s rows
 * and then the privacy policy and the terms, and GitHub, Alto's source; the notifications apps sent; and, beside the version, the theme. The page's
 * corner opens it (AccountButton), and the sidebar's foot (NavSidebar.tsx).
 */
export function AltoMenu({ anchor, side, sideOffset, align = "end", onClose, help }: Pick<ComponentProps<typeof Menu>, "anchor" | "side" | "sideOffset" | "align"> & { onClose: () => void; help: GooeyAction[] }) {
  const { accounts, cloud, saved } = useAccounts();
  const { signInLabel } = useCloudSignIn();
  const navigate = useNavigate();
  const update = useUpdate();
  const shown = useSyncExternalStore(onThemeChanged, theme);
  return (
    <Menu label={PRODUCT_NAME} anchor={anchor} side={side} sideOffset={sideOffset} align={align} className="min-w-[min(max(220px,var(--radix-dropdown-menu-trigger-width)),100vw_-_16px)]" onClose={onClose}>
      {accounts.length > 0 && (
        <>
          <MenuLabel>Accounts</MenuLabel>
          {/* Every account and what is done with them, in one section. All are signed in at once: the checked one is the default, where new files go. */}
          {accounts.map((a) => (
            <MenuItem key={a.host} media={<Avatar label={a.label} image={a.image} />} checked={saved?.default === a.host} onClick={() => void setDefaultHost(a.host)}>
              {a.label}
            </MenuItem>
          ))}
        </>
      )}
      {cloud.status === "signed-out" && (
        <MenuItem icon="login-01" onClick={() => void signIn()}>
          {signInLabel}
        </MenuItem>
      )}
      <MenuItem icon="user-multiple" onClick={() => openSettings("accounts")}>
        Manage accounts
      </MenuItem>
      {cloud.status === "signed-in" && (
        <MenuItem icon="logout-01" onClick={signOutPressed}>
          {/* Of several, it signs out of the Alto Cloud's alone. */}
          {accounts.length > 1 ? `Sign out of ${accounts.find((a) => a.host === CLOUD)?.label}` : "Sign out"}
        </MenuItem>
      )}
      <MenuSeparator />
      {update && (
        <MenuItem icon="refresh" onClick={update.run}>
          {update.label}
        </MenuItem>
      )}
      <MenuItem icon="settings-01" onClick={() => openSettings()}>
        Settings
      </MenuItem>
      <MenuSub label="Help" icon="help-circle">
        {help.map((a) => (
          <MenuItem key={a.label} icon={a.icon} onClick={() => a.onClick(null)}>
            {a.label}
          </MenuItem>
        ))}
        {help.length > 0 && <MenuSeparator />}
        <MenuItem icon="square-lock-02" onClick={() => navigate("/privacy")}>
          Privacy policy
        </MenuItem>
        <MenuItem icon="file-01" onClick={() => navigate("/terms")}>
          Terms
        </MenuItem>
      </MenuSub>
      <MenuItem media={<KitIcon name={GithubLogo} size={16} />} onClick={() => void window.open(SOURCE, "_blank", "noopener,noreferrer")}>
        GitHub
      </MenuItem>
      <MenuSeparator />
      {cloud.status === "signed-in" && <Notifications open={navigate} />}
      {/* The version, and the theme beside it. */}
      <div className="menu-foot flex items-center justify-between gap-2 pr-1">
        <MenuLabel>{PRODUCT_NAME} {PRODUCT_VERSION}</MenuLabel>
        {/* Menu items to the arrow keys, but a choice here keeps the menu open, so the change shows under it. */}
        <MenuChoices
          keepOpen
          label="Theme"
          value={shown}
          options={THEMES}
          size={14}
          className="theme-toggle relative isolate flex gap-0.5 p-0.5 rounded-full bg-muted [view-transition-name:account-theme] before:absolute before:-z-1 before:pointer-events-none before:inset-y-0.5 before:left-0.5 before:w-7 before:rounded-full before:bg-popover before:[box-shadow:0_0_0_1px_var(--line),0_1px_2px_rgb(0_0_0_/_0.06)] has-[>:nth-child(2)[aria-checked=true]]:before:translate-x-7.5 has-[>:nth-child(3)[aria-checked=true]]:before:translate-x-15 motion-safe:not-has-focus-visible:before:[transition:translate_240ms_var(--kit-ease)]"
          choice="w-7 h-6 rounded-full text-ink-subtle focus:bg-transparent focus:text-ink focus-visible:[outline:2px_solid_var(--ring)] focus-visible:outline-offset-1 aria-checked:text-ink"
          onChange={setTheme}
        />
      </div>
    </Menu>
  );
}

/**
 * The cloud's notifications to the person: what apps sent them (alto.notify()), and Alto's own, each under the name
 * of the app it is from ("From Tasks": the words are the app's). An app never allowed notifications has one line, Alto's
 * (`held`), with the question; one Alto can't ask about here has none. One with a path (a file filling up, an app's notice, an invite: Home, where it waits) opens it when tapped. An app that lists
 * "notifications" in alto.apis and was never asked is asked from its newest notice here (src/lib/push.ts). None (or
 * still loading): no section at all. What an admin of Alto changed for them stands first, however many others there are,
 * until they press Got it or open its file.
 */
function Notifications({ open }: { open: (path: string) => void }) {
  const [notes, setNotes] = useState<(CloudNotice & { appName?: string; ask?: InstalledApp })[] | null>(null);
  useEffect(() => {
    void notifications()
      .then(async (list) => {
        const asked = new Set<string>();
        const out = [];
        for (const n of [...list.filter((n) => n.unseen), ...list.filter((n) => !n.unseen).slice(0, 8)]) {
          const app = await appWithBundleId(n.app).catch(() => undefined);
          const ask = app?.apis?.includes("notifications") && !asked.has(n.app) && (await grantsOf(n.app).catch(() => ({ notifications: "unread" }) as const)).notifications === undefined ? app : undefined;
          asked.add(n.app);
          if (n.held && !ask) continue;
          out.push({ ...n, appName: app?.name, ...(ask ? { ask } : {}) });
        }
        return out;
      })
      .then(setNotes, () => setNotes([]));
  }, []);
  if (!notes?.length) return null;
  // One that fails is first again next time.
  const saw = (n: CloudNotice) => void (n.unseen && n.key && sawNotice(n.key).catch(() => {}));
  return (
    <>
      <MenuLabel>Notifications</MenuLabel>
      <div className="header-menu-notes py-0 px-2">
        <ul className="account-notes mt-0 mx-0 mb-1.5 p-0 list-none grid gap-1.5 [&_li]:grid [&_span]:text-muted-foreground [&_span]:text-caption">
          {notes.map((n) => {
            const text = (
              <>
                {(n.appName || !n.own) && (
                  <span>
                    {n.held || n.own ? "" : "From "}
                    {n.appName ? shownName(n.appName, n.app) : "an app that isn’t on this device"}
                  </span>
                )}
                <strong>{n.title}</strong>
                {n.body && <span>{n.body}</span>}
                {n.said?.map(({ label, text }) => (
                  // Somebody's own words, in a box: none of them can pass for Alto's.
                  <span key={label} className="mt-1 grid grid-cols-[4rem_1fr] gap-2 items-baseline">
                    <span>{label}</span>
                    <span className="py-0.5 px-2 border border-border rounded-sm bg-subtle wrap-anywhere">{text}</span>
                  </span>
                ))}
              </>
            );
            return (
              <li key={`${n.at}-${n.title}`}>
                {n.path ? (
                  // A notice that opens its file: the whole notice is the button.
                  <MenuWords className="account-note-open grid gap-0 focus:no-underline focus:[&_strong]:underline" onClick={() => (saw(n), open(n.path!))}>
                    {text}
                  </MenuWords>
                ) : (
                  text
                )}
                {n.unseen && (
                  <MenuWords className="account-note-saw block justify-self-start mt-0.5 text-[color:var(--accent,inherit)] text-[length:var(--text-caption)] underline" onClick={() => saw(n)}>
                    Got it
                  </MenuWords>
                )}
                {n.ask && (
                  // An app's ask to push its notices, under its newest notice.
                  <MenuWords className="account-note-allow block justify-self-start mt-0.5 text-[color:var(--accent,inherit)] text-[length:var(--text-caption)] underline" onClick={() => void waited(requestPermission(n.ask!, "notifications"))}>
                    Allow notifications from {shownName(n.ask.name, n.ask.bundleId)}…
                  </MenuWords>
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
