import { useRef, useState, useSyncExternalStore, type ComponentProps } from "react";
import { useNavigate } from "react-router";
import { isUnread } from "../../lib/cloud";
import { signIn } from "../../account/sign-in/sign-in";
import { useAccounts, useCloudSignIn } from "../../account/identity/host-accounts";
import { openSettings } from "../settings/open";
import { THEMES, onThemeChanged, setTheme, theme } from "../../lib/theme";
import { PRODUCT_NAME, PRODUCT_VERSION, DISCORD, SOURCE, X } from "../../name";
import { Icon as KitIcon } from "alto-ui/kit/icons";
import { DiscordLogo, GithubLogo, XLogo } from "alto-ui/kit/logos";
import { Avatar } from "../../components/Avatar";
import { Menu, MenuChoices, MenuItem, MenuLabel, MenuSeparator, MenuSub } from "../../components/Menu";
import type { GooeyAction } from "./GooeyPlus";
import { useHelp } from "../../components/Help";
import { Icon } from "../../components/Icon";
import { Notices } from "../notices/Notices";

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
 * which for a guest begins with Sign in. Their notifications are beside it (Notices.tsx). `away`: faded out, since something else has the corner, above all the open sidebar, whose foot has the same button. `className`: its place, on itself, so that nothing of it is in the way while `away`.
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
      {!away && <Notices />}
      {open && !away && <AltoMenu anchor={button.current} side="top" align="start" onClose={() => setOpen(false)} help={help.actions} />}
      {help.video}
    </div>
  );
}

/** Where Alto is besides here, under Help. */
const SOCIALS = [
  ["GitHub", GithubLogo, SOURCE],
  // In the ink, as the two beside it are.
  ["Discord", { ...DiscordLogo, body: DiscordLogo.body.replace("#5865f2", "currentColor") }, DISCORD],
  ["X", XLogo, X],
] as const;

/**
 * Alto's menu, laid out after aiellie.apps' (apps/apps/src/me.tsx): Sign in to the Alto Cloud while signed out of it,
 * Manage accounts, which opens them in a dialog (account/identity/Accounts.tsx), Settings, and Help, a menu beside this
 * one with `help`'s rows, then GitHub, Discord and X, then the privacy policy and the terms; and, beside the version, the
 * theme. The page's corner opens it (AccountButton), and the sidebar's foot (NavSidebar.tsx).
 */
export function AltoMenu({ anchor, side, sideOffset, align = "end", onClose, help }: Pick<ComponentProps<typeof Menu>, "anchor" | "side" | "sideOffset" | "align"> & { onClose: () => void; help: GooeyAction[] }) {
  const { cloud } = useAccounts();
  const { signInLabel } = useCloudSignIn();
  const navigate = useNavigate();
  const shown = useSyncExternalStore(onThemeChanged, theme);
  return (
    <Menu label={PRODUCT_NAME} anchor={anchor} side={side} sideOffset={sideOffset} align={align} className="min-w-[min(max(220px,var(--radix-dropdown-menu-trigger-width)),100vw_-_16px)]" onClose={onClose}>
      {cloud.status === "signed-out" && (
        <MenuItem icon="login-01" onClick={() => void signIn()}>
          {signInLabel}
        </MenuItem>
      )}
      <MenuItem icon="user-multiple" onClick={() => openSettings("accounts")}>
        Manage accounts
      </MenuItem>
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
        {SOCIALS.map(([name, logo, href]) => (
          <MenuItem key={name} media={<KitIcon name={logo} size={16} />} onClick={() => void window.open(href, "_blank", "noopener,noreferrer")}>
            {name}
          </MenuItem>
        ))}
        <MenuSeparator />
        <MenuItem icon="square-lock-02" onClick={() => navigate("/privacy")}>
          Privacy policy
        </MenuItem>
        <MenuItem icon="file-01" onClick={() => navigate("/terms")}>
          Terms
        </MenuItem>
      </MenuSub>
      <MenuSeparator />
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
