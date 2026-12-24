import { useEffect, useRef, useState, useSyncExternalStore, type ComponentProps } from "react";
import { useLocation, useNavigate } from "react-router";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "alto-ui/dropdown-menu";
import { isUnread, notifications, signOut, type CloudNotice } from "../lib/cloud";
import { signIn } from "../lib/sign-in";
import { useAccounts } from "../lib/accounts";
import { appWithBundleId, type InstalledApp } from "../lib/apps";
import { setDefaultHost } from "../lib/live-workers/saved-hosts";
import { CLOUD } from "../lib/live-workers/model";
import { grantsOf, requestPermission } from "../lib/permissions";
import { tabAt } from "../lib/file-addresses";
import { shownName } from "../lib/shown-name";
import { useStoreAccess } from "../lib/catalog";
import { earlierHome, restoreEarlier } from "../lib/home-sync";
import { setHomeView, useHomeView } from "../lib/home-view";
import { applyUpdate, useInstall, usePwa } from "../lib/pwa";
import { openQuickOpen, openSettings } from "../lib/sandbox";
import { Button, IconButton } from "./Button";
import { NewAppMenu, useAddMenu } from "./NewApp";
import { Tooltip } from "./Tooltip";
import { THEMES, onThemeChanged, setTheme, theme } from "../lib/theme";
import { PRODUCT_NAME, PRODUCT_VERSION } from "../name";
import { Avatar } from "./Avatar";
import { Menu, MenuItem, MenuSeparator, MenuSub } from "./Menu";
import type { GooeyAction } from "./GooeyPlus";
import { HelpGoo, TipsBar } from "./Help";
import { LEGAL } from "./LegalLinks";
import { Icon } from "./Icon";
import { waited } from "../lib/stale-chunks";
import { barButton, floatBar, headerMenu } from "./looks";



/** Create beside Log in in the header while signed out, on a wide screen: as wide and as light as the outlined one. */
const pairButton = "py-0! px-3.5! font-normal!";

/**
 * Signed out, first Log in and Create (the New app dialog). Then Search, while Home's tips are on their
 * lit bulb (components/Help.tsx TipsBar), and the person: the first signed-in account's face or letters, or a guest's.
 * Under it is Alto's menu (AltoMenu), whose Help lets its
 * actions out from under the account's bar (components/Help.tsx HelpGoo). With `nav`, the sidebar is open and has
 * Search and the person (NavSidebar.tsx): neither is here. On a `phone` the person is in the sidebar's sheet, and the
 * header's buttons are flat, a row of icons as Agentbase's phone has.
 */
export function HeaderMenus({ onHome, nav, phone }: { onHome: boolean; nav?: boolean; phone?: boolean }) {
  // On a phone the person is in the sidebar's sheet, with Alto's menu: the header keeps Search.
  const person = !nav && !phone;
  const { accounts, cloud } = useAccounts();
  const add = useAddMenu();
  const button = useRef<HTMLButtonElement>(null);
  /** Alto's menu, under the account's button. */
  const [open, setOpen] = useState(false);
  const [help, setHelp] = useState(false);
  // Help is Home's: another page (Back by a key or a swipe) closes it, as it closes a menu (Menu.tsx).
  useEffect(() => {
    if (!onHome) setHelp(false);
  }, [onHome]);
  const first = accounts[0];
  // Signed in nowhere, the person is a guest, unless that couldn't be read just now.
  const who = first?.label ?? (isUnread(cloud) ? "Account" : "Guest");
  return (
    <>
      {cloud.status === "signed-out" && (
        // Signed out: Log in and Create, out in the header rather than in the menu, a pair as the landing page's bar has
        // them: the same height, shape and words' size, Log in outlined and Create the one filled button. On a phone
        // each is its icon alone, flat as the header's others are. What Alto is, is Explore, in the sidebar.
        <>
          {phone ? (
            <>
              <div className={floatBar}>
                <button type="button" className={barButton} aria-label="Log in" onClick={() => void signIn()}>
                  <Icon name="login-01" size={16} />
                </button>
              </div>
              <NewAppMenu start={add.start} />
            </>
          ) : (
            <>
              <Button outlined className="[--button-ground:var(--bar-surface)]" onClick={() => void signIn()}>
                Log in
              </Button>
              <Button className={pairButton} aria-haspopup="dialog" onClick={add.start}>
                Create
              </Button>
            </>
          )}
        </>
      )}
      {!nav && (
        <div className={floatBar}>
          <Tooltip side="bottom" shortcut="mod+k" trigger={<IconButton label="Search" icon="search-01" onClick={openQuickOpen} />}>
            Search
          </Tooltip>
        </div>
      )}
      {onHome && <TipsBar />}
      {/* The account menu's Help (components/Help.tsx HelpGoo): a bar's size, surface and ink, so its actions are of
         the header's bars, as far apart as they are (6px). The blobs' shadow is the bars' (--kit-shadow-pill), cast
         after the goo runs them together. It has no plus: it lies under the account's bar, at the end its face is at,
         until the menu's Help lets the actions out from under it. */}
      {person && (
        <div className={`${floatBar} account-bar relative`}>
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
          <DropdownMenu open={open} onOpenChange={setOpen}>
            <Tooltip
              side="bottom"
              trigger={
                // The person's button: their face or letters in the ink. Their name is its tip, and in the menu.
                <DropdownMenuTrigger asChild>
                  <button
                    ref={button}
                    className="header-avatar flex items-center justify-center w-7 h-7 p-0 border-none rounded-full bg-transparent [transition:background-color_80ms_ease-out] [&_.avatar]:w-6 [&_.avatar]:h-6 [&_.avatar]:border-none [&_.avatar]:bg-foreground [&_.avatar]:text-background [&_.avatar]:text-[length:10px] [&&.header-avatar]:[&:is(:hover,_[aria-expanded='true'])]:bg-(color:--bar-hover) focus-visible:outline-none focus-visible:[box-shadow:0_0_0_2px_var(--muted)]"
                    aria-label={first ? `${PRODUCT_NAME} menu: ${first.label}` : `${PRODUCT_NAME} menu: ${isUnread(cloud) ? "can't check your sign-in" : "not signed in"}`}
                  >
                    <Avatar label={who} image={first?.image} text={who.slice(0, 2)} />
                  </button>
                </DropdownMenuTrigger>
              }
            >
              {first?.label ?? "Account"}
            </Tooltip>
            <AltoMenu align="end" sideOffset={10} onHome={onHome} onClose={() => setOpen(false)} onHelp={() => setHelp(true)} />
          </DropdownMenu>
        </div>
      )}
    </>
  );
}

/** The kit's menu (alto-ui/dropdown-menu) in the shell's look, as the header's other menus have it (headerMenu): its glass, its corners, its type. */
const panel = "z-30 min-w-[min(220px,100vw_-_16px)] max-w-[calc(100vw_-_16px)] max-h-[min(var(--radix-dropdown-menu-content-available-height),calc(100dvh_-_72px_-_var(--safe-top)))] p-1.5 rounded-[var(--kit-menu-radius)] bg-(color:--kit-glass) [-webkit-backdrop-filter:var(--kit-menu-blur)] [backdrop-filter:var(--kit-menu-blur)] text-ink text-[length:var(--text-ui)] leading-(--leading-ui) shadow-kit-menu ring-0 outline-none [scrollbar-width:none] motion-reduce:[--tw-animation-duration:0s]";
/** Help's rows beside it; on a phone they are in the menu itself, under their row. */
const subPanel = "z-31 min-w-35 rounded-lg text-ink ring-0 outline-none not-data-inline:shadow-menu motion-reduce:[--tw-animation-duration:0s] data-inline:border-line";
const row = "[&_svg]:block gap-1.5 min-h-[28.57px] py-0 px-2 rounded-[12px] text-[length:var(--text-ui)] leading-(--leading-ui) focus:bg-hover data-open:bg-hover";
const label = "pt-1.5 px-2 pb-1 text-[length:var(--text-caption)] leading-(--leading-caption) font-normal text-ink-subtle";
const line = "mx-2 my-1 bg-line";
/** A row that is words alone, underlined under the pointer or the keys: a notice, the terms. */
const words = "min-h-0 p-0 rounded-none text-inherit text-[length:inherit] leading-[inherit] focus:bg-transparent focus:text-inherit";

/**
 * Alto's menu, laid out after aiellie.apps' (apps/apps/src/me.tsx): in one section the accounts the shell is signed in
 * to, the default one checked, Manage accounts (in Settings) and Sign in or Sign out of the Alto Cloud (where it has a
 * sign-in); then Reload to update (while a new version waits), Settings, Agents (signed in), on Home Help, and
 * Install Alto (Chromium's install dialog, or the iOS hint); the
 * notifications apps sent; and, beside the version, the theme. Help is `onHelp`, the header's, which lets its actions out
 * from under the account's bar. Without it this is the sidebar's (NavSidebar.tsx), which has Agents as a row and Install
 * beside the person: neither is here, and Help, on every page, is a menu beside this one with `help`'s rows and then the
 * privacy policy and the terms, which are not at the menu's foot.
 *
 * What a DropdownMenu's trigger opens: under it, or on `side`, and on the other where there is no room. `container`: the
 * open <dialog> it is in. Another page (Back by a key or a swipe) closes it.
 */
export function AltoMenu({ side, sideOffset, align, container, onHome, onClose, onHelp, help = [] }: Pick<ComponentProps<typeof DropdownMenuContent>, "side" | "sideOffset" | "align" | "container"> & { onHome: boolean; onClose: () => void; onHelp?: () => void; help?: GooeyAction[] }) {
  const { accounts, cloud, saved } = useAccounts();
  const navigate = useNavigate();
  const { updateReady } = usePwa();
  const install = useInstall();
  const shown = useSyncExternalStore(onThemeChanged, theme);
  const { pathname } = useLocation();
  const close = useRef(onClose);
  close.current = onClose;
  // An open file is one page, whatever its address: its own, once the cloud names it, or its app's next step.
  const page = tabAt(pathname)?.id ?? pathname;
  useEffect(() => close.current(), [page]);
  // A pick acts in its own tap: only there does the browser open a tab, Safari from the installed app or an install
  // dialog. One that takes the focus in the page (Settings, Help's actions, the video) waits for the menu to be gone:
  // until then the page under it takes none, and then its button has it back.
  const next = useRef<() => void>(undefined);
  const then = (fn: () => void) => () => void (next.current = fn);
  return (
    <DropdownMenuContent
      side={side}
      sideOffset={sideOffset}
      align={align}
      container={container}
      className={panel}
      onCloseAutoFocus={() => {
        // After Radix has given the button its focus.
        if (next.current) queueMicrotask(next.current);
        next.current = undefined;
      }}
    >
      {accounts.length > 0 && (
        <>
          <DropdownMenuLabel className={label}>Accounts</DropdownMenuLabel>
          {/* Every account and what is done with them, in one section. All are signed in at once: the checked one is the default, where new files go. */}
          <DropdownMenuRadioGroup value={saved?.default ?? ""} onValueChange={(host) => void setDefaultHost(host)}>
            {accounts.map((a) => (
              <DropdownMenuRadioItem key={a.host} value={a.host} className={`${row} pr-8 [&_.avatar]:w-5 [&_.avatar]:h-5 [&_.avatar]:border-none [&_.avatar]:text-[length:10px]`}>
                <Avatar label={a.label} image={a.image} />
                <span className="truncate">{a.label}</span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </>
      )}
      <DropdownMenuItem className={row} onSelect={then(() => openSettings("accounts"))}>
        <Icon name="user-multiple" />
        Manage accounts
      </DropdownMenuItem>
      {cloud.status === "signed-out" && (
        <DropdownMenuItem className={row} onSelect={() => void signIn()}>
          <Icon name="login-01" />
          Sign in
        </DropdownMenuItem>
      )}
      {cloud.status === "signed-in" && (
        <DropdownMenuItem className={row} onSelect={() => void signOut()}>
          <Icon name="logout-01" />
          {/* Of several, it signs out of the Alto Cloud's alone. */}
          <span className="truncate">{accounts.length > 1 ? `Sign out of ${accounts.find((a) => a.host === CLOUD)?.label}` : "Sign out"}</span>
        </DropdownMenuItem>
      )}
      <DropdownMenuSeparator className={line} />
      {updateReady && (
        <DropdownMenuItem className={row} onSelect={applyUpdate}>
          <Icon name="refresh" />
          Reload to update
        </DropdownMenuItem>
      )}
      <DropdownMenuItem className={row} onSelect={then(() => openSettings())}>
        <Icon name="settings-01" />
        Settings
      </DropdownMenuItem>
      {cloud.status === "signed-in" && onHelp && (
        <DropdownMenuItem className={row} onSelect={() => navigate("/agents")}>
          <Icon name="robot-01" />
          Agents
        </DropdownMenuItem>
      )}
      {onHome && onHelp && (
        <DropdownMenuItem className={row} onSelect={then(onHelp)}>
          <Icon name="help-circle" />
          Help
        </DropdownMenuItem>
      )}
      {!onHelp && (
        <DropdownMenuSub>
          <DropdownMenuSubTrigger className={row}>
            <Icon name="help-circle" />
            Help
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className={subPanel}>
            {help.map((a) => (
              <DropdownMenuItem key={a.label} className={row} onSelect={a.takesFocus ? then(() => a.onClick(null)) : () => a.onClick(null)}>
                <Icon name={a.icon} />
                {a.label}
              </DropdownMenuItem>
            ))}
            {help.length > 0 && <DropdownMenuSeparator className={line} />}
            <DropdownMenuItem className={row} onSelect={() => navigate("/privacy")}>
              <Icon name="square-lock-02" />
              Privacy policy
            </DropdownMenuItem>
            <DropdownMenuItem className={row} onSelect={() => navigate("/terms")}>
              <Icon name="file-01" />
              Terms
            </DropdownMenuItem>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      )}
      {install && onHelp && (
        <DropdownMenuItem className={row} onSelect={install}>
          <Icon name="download-01" />
          Install {PRODUCT_NAME}
        </DropdownMenuItem>
      )}
      <DropdownMenuSeparator className={line} />
      {cloud.status === "signed-in" && <Notifications then={then} open={navigate} />}
      {/* The version, and the theme beside it. */}
      <div className="menu-foot flex items-center justify-between gap-2 pr-1">
        <DropdownMenuLabel className={label}>{PRODUCT_NAME} {PRODUCT_VERSION}</DropdownMenuLabel>
        {/* Menu items to the arrow keys, but a choice here keeps the menu open, so the change shows under it. */}
        <DropdownMenuRadioGroup className="theme-toggle flex gap-0.5 p-0.5 rounded-full bg-muted" aria-label="Theme" value={shown} onValueChange={(to) => setTheme(to as typeof shown)}>
          {THEMES.map((t) => (
            <DropdownMenuRadioItem
              key={t.value}
              value={t.value}
              aria-label={t.label}
              title={t.label}
              onSelect={(e) => e.preventDefault()}
              className="grid place-items-center w-7 h-6 min-h-0 p-0 rounded-full text-ink-subtle focus:bg-transparent focus:text-ink focus-visible:[outline:2px_solid_var(--ring)] focus-visible:outline-offset-1 aria-checked:bg-popover aria-checked:text-ink aria-checked:[box-shadow:0_0_0_1px_var(--line),0_1px_2px_rgb(0_0_0_/_0.06)] [&_svg:not([class*='size-'])]:size-3.5 [&>[data-slot=dropdown-menu-radio-item-indicator]]:hidden"
            >
              <Icon name={t.icon} size={14} />
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </div>
      {onHelp && (
        <div className="menu-legal flex gap-3 px-2 pb-1.5 text-caption leading-caption text-ink-subtle">
          {LEGAL.map((l) => (
            <DropdownMenuItem key={l.href} asChild className={`${words} no-underline focus:underline`}>
              <a href={l.href} target="_blank" rel="noopener">
                {l.label}
              </a>
            </DropdownMenuItem>
          ))}
        </div>
      )}
    </DropdownMenuContent>
  );
}

const SETS = [{ value: "store", label: "Store", icon: "store-01" }] as const;

const SHOWS = [
  { value: "grid", label: "Icons", icon: "grid-view" },
  { value: "list", label: "List", icon: "left-to-right-list-bullet" },
] as const;
/**
 * What Home shows and how (lib/home-view.ts), as a menu's rows, after aiellie.apps' Apps (apps/apps/src/apps.tsx View).
 * First, for the App Store's members, its apps as a set: a row, checked while it is on: a press shows the set in Home's
 * place, and another puts Home back. (The library was one too: it is a page now, pages/Library.tsx.) Then a row a
 * setting, each with its choices in a menu beside it: as icons or a list; their order; and their icons' size. For the
 * View menu, and Home's own on its ground (pages/Dashboard.tsx), which opens the App Store itself, so it has no Store
 * row (`noStore`).
 */
export function ViewRows({ noStore }: { noStore?: boolean }) {
  const view = useHomeView();
  const { sets, sort, size } = view;
  // The store is for its members: for anyone else it isn't offered, nor shown (pages/Dashboard.tsx).
  const store = useStoreAccess();
  // This device's Home from before it was joined with the person's others, for a while (lib/home-sync.ts).
  const [earlier, setEarlier] = useState(false);
  useEffect(() => void earlierHome().then((e) => setEarlier(!!e), () => {}), []);
  return (
    <>
      {SETS.filter((s) => (store && !noStore) || s.value !== "store").map((s) => (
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
      {earlier && (
        <MenuItem icon="history" onClick={() => void restoreEarlier()}>
          Use this device&apos;s earlier Home
        </MenuItem>
      )}
    </>
  );
}
/** The View menu, under View in the picked apps' bar on Home (pages/Dashboard.tsx): Clear filters at its end puts Home back to how it starts. */
export function ViewMenu({ anchor, align = "end", onClose }: { anchor: HTMLElement | null; align?: "start" | "end"; onClose: () => void }) {
  const view = useHomeView();
  const changed = view.sets.length > 0 || view.show !== "grid" || view.sort !== "manual" || view.size !== "medium";
  return (
    <Menu label="View" anchor={anchor} align={align} width={200} className={headerMenu} onClose={onClose}>
      <ViewRows />
      <MenuSeparator />
      <MenuItem icon="cancel-01" disabled={!changed} onClick={() => setHomeView({ sets: [], show: "grid", sort: "manual", size: "medium" })}>
        Clear filters
      </MenuItem>
    </Menu>
  );
}

/**
 * The cloud's notifications to the person: what apps sent them (alto.notify()), and Alto's own, each under the name
 * of the app it is from ("From Tasks": the words are the app's). An app never allowed notifications has one line, Alto's
 * (`held`), with the question; one Alto can't ask about here has none. One with a path (a file filling up, an app's notice, an invite: Home, where it waits) opens it when tapped. An app that lists
 * "notifications" in alto.apis and was never asked is asked from its newest notice here (src/lib/push.ts). None (or
 * still loading): no section at all.
 */
function Notifications({ open, then }: { open: (path: string) => void; then: (fn: () => void) => () => void }) {
  const [notes, setNotes] = useState<(CloudNotice & { appName?: string; ask?: InstalledApp })[] | null>(null);
  useEffect(() => {
    void notifications()
      .then(async (list) => {
        const asked = new Set<string>();
        const out = [];
        for (const n of list.slice(0, 8)) {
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
  return (
    <>
      <DropdownMenuLabel className={label}>Notifications</DropdownMenuLabel>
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
              </>
            );
            return (
              <li key={`${n.at}-${n.title}`}>
                {n.path ? (
                  // A notice that opens its file: the whole notice is the button.
                  <DropdownMenuItem className={`account-note-open ${words} grid gap-0 cursor-pointer focus:[&_strong]:underline`} onSelect={() => open(n.path!)}>
                    {text}
                  </DropdownMenuItem>
                ) : (
                  text
                )}
                {n.ask && (
                  // An app's ask to push its notices, under its newest notice.
                  <DropdownMenuItem
                    className={`account-note-allow ${words} block justify-self-start mt-0.5 text-[color:var(--accent,inherit)] text-[length:var(--text-caption)] underline cursor-pointer`}
                    onSelect={then(() => void waited(requestPermission(n.ask!, "notifications")))}
                  >
                    Allow notifications from {shownName(n.ask.name, n.ask.bundleId)}…
                  </DropdownMenuItem>
                )}
              </li>
            );
          })}
        </ul>
      </div>
      <DropdownMenuSeparator className={line} />
    </>
  );
}
