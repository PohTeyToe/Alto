// What a page over Home's wallpaper has at its top right, Home (Layout.tsx), a new tab's page (start/NewTabPane.tsx) and an app's start page (start/StartPane.tsx):
// a bar of two buttons, as Canvas and Pages have theirs, each with a panel beside the page, as Pages has its own
// (Panels.tsx UnderPanel). The open ones share one card, as tabs across its top (PanelTabs.tsx). Customize changes Alto's theme, the background, which is one for them all, the sidebar, what is of glass, and what is the
// page's own; Apps has every app there is. On a phone the card is a sheet over the page.
import { createContext, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { listApps, onAppsChanged, type AppSummary } from "../lib/apps";
import { useAssistant } from "../lib/assistant";
import { mine } from "../lib/brought";
import { openApp } from "../lib/files";
import { earlierHome, restoreEarlier } from "../lib/home-sync";
import { setHomeView, useHomeView } from "../lib/home-view";
import { appPin } from "../lib/pinned";
import { useRemovals } from "../lib/remove-app";
import { say } from "../lib/say";
import { useStorePlace } from "../lib/store-role";
import { BACKGROUNDS, GLASS, THEMES, backgroundMotion, glassParts, onThemeChanged, setBackgroundMotion, setGlass, setSidebarFloats, setTheme, sidebarFloats, theme } from "../lib/theme";
import { useKept } from "../lib/use-kept";
import { useOpenApp } from "../lib/use-open-app";
import { AppIcon } from "./AppIcon";
import { BackgroundChoice } from "./BackgroundChoice";
import { Button, IconButton } from "./Button";
import { Icon, type IconName } from "./Icon";
import { UnderPanel, useIsMobile } from "./Panels";
import { PanelTabs, type PanelTab } from "./PanelTabs";
import type { Where } from "./QuickOpen";
import { barFocus, flatBar, floatBar, switchToggle } from "./looks";

export type Thing = { key: string; name: string; picture: ReactNode; open: () => Promise<Where | undefined> };

export const appThing = (app: AppSummary): Thing => ({
  key: appPin(app.id),
  name: app.name,
  picture: <AppIcon name={app.name} icon={app.icon} appKey={app.key} />,
  open: async () => {
    const tab = await openApp(app.id);
    return tab ? { tab } : undefined;
  },
});

/** The person's apps, but for those the shell has places of its own for: the assistant's and the store's. Undefined until they are read. */
export function useApps(): AppSummary[] | undefined {
  const { removing } = useRemovals();
  const assistant = useAssistant()?.did;
  const store = useStorePlace().did;
  const [listed, setApps] = useState<AppSummary[]>();
  useEffect(() => {
    const read = () => void listApps().then(setApps, () => setApps([]));
    read();
    return onAppsChanged(read);
  }, []);
  return useMemo(() => listed?.filter((a) => !removing.has(a.id) && a.bundleId !== store && a.bundleId !== assistant), [listed, removing, store, assistant]);
}

// A thing's tile: its picture, as large as the list around it says (--icon), over its name.
const tile =
  "w-full h-auto flex flex-col items-center gap-2 pt-3 pb-2 px-1 border-0 rounded-[14px] bg-transparent text-ink text-ui leading-ui [font-family:inherit] font-normal outline-none [transition:background-color_120ms_ease-out] [&:is(:hover,:focus-visible)]:bg-[color-mix(in_srgb,var(--kit-hover)_70%,transparent)] active:bg-kit-hover";

export function Tile({ thing, onPick }: { thing: Pick<Thing, "name" | "picture">; onPick: () => void }) {
  return (
    <button type="button" className={tile} onClick={onPick}>
      {thing.picture}
      <span className="flex-none max-w-full overflow-hidden text-ellipsis whitespace-nowrap">{thing.name}</span>
    </button>
  );
}

/** How wide a panel is at first, as Pages' panels are, and the least and the most a drag of its edge makes it. */
const PANEL_WIDTH = 296;
const PANEL_LIMITS = [200, 480] as const;
/** The least the page keeps beside it: with less, the panel is a sheet, as on a phone. */
const PAGE_LEAST = 320;

const PANELS = [
  { id: "customize", label: "Customize", icon: "magic-wand-01" },
  { id: "apps", label: "Apps", icon: "grid-view" },
] as const satisfies { id: string; label: string; icon: IconName }[];
/** The two, and a start page's own (start/StartPane.tsx). */
export type PanelId = (typeof PANELS)[number]["id"] | "info" | "updates" | "tools" | "new";

/**
 * Which of `page`'s panels are open, as tabs of one card, which of them is in front, and how wide the card is. Apps stays open, and the card as
 * wide as it was left, on this device, as Pages keeps its own; on a phone, or where the page (`pane`) would be left too little, it is a sheet, which
 * never comes up by itself. `here`: the page is there.
 */
export function usePagePanels(page: "home" | "new-tab" | "start" | "preview", pane: RefObject<HTMLElement | null>, here = true) {
  const [room, setRoom] = useState(Infinity);
  useLayoutEffect(() => {
    const read = () => setRoom(pane.current!.clientWidth - 16 - PAGE_LEAST);
    read();
    const sizes = new ResizeObserver(read);
    sizes.observe(pane.current!);
    return () => sizes.disconnect();
  }, [pane]);
  const mobile = useIsMobile();
  const phone = mobile || room < PANEL_LIMITS[0];
  const [stays, setStays] = useKept(`alto:${page}-apps`, false);
  /** The tabs, and the one in front. A closed card keeps them: it shows them on its way out, and a drag can open it again. */
  const [{ tabs, front }, setTabs] = useState<{ tabs: PanelId[]; front: PanelId }>({ tabs: ["apps"], front: "apps" });
  const [beside, setBeside] = useState(stays);
  const [sheet, setSheet] = useState(false);
  const [kept, setWidth] = useKept(`alto:${page}-apps-width`, PANEL_WIDTH);
  const width = Math.min(kept, Math.max(PANEL_LIMITS[0], room));
  const up = here && (phone ? sheet : beside);
  const open = up ? front : undefined;
  const buttons = useRef<Partial<Record<PanelId, HTMLButtonElement | null>>>({});
  const body = useRef<HTMLDivElement>(null);
  const put = (up: boolean, to = { tabs, front }) => {
    setTabs(to);
    if (phone) return setSheet(up);
    setBeside(up);
    setStays(up && to.tabs.includes("apps"));
  };
  /** Opens one: its tab, where it has one. Else it takes the place of a panel that is alone, and is one more beside several. */
  const show = (id: PanelId) => put(true, { tabs: !up ? [id] : tabs.includes(id) ? tabs : tabs.length === 1 ? [id] : [...tabs, id], front: id });
  const close = () => {
    put(false);
    buttons.current[front]?.focus({ preventScroll: true });
  };
  /** Closes one: the next is in front then, and with the last the card goes. */
  const drop = (id: PanelId) => {
    const left = tabs.filter((t) => t !== id);
    if (!left.length) return close();
    put(true, { tabs: left, front: front === id ? left[Math.min(tabs.indexOf(id), left.length - 1)]! : front });
  };
  return {
    phone,
    /** The one in front. */
    open,
    tabs,
    front,
    /** Whether it is open, in front or not. */
    has: (id: PanelId) => up && tabs.includes(id),
    show,
    /** Opens one as a tab beside the others. */
    add: (id: PanelId) => put(true, { tabs: [...tabs, id], front: id }),
    drop,
    /** Closes all but this one, where it is open. */
    only: (id: PanelId) => put(up && tabs.includes(id), up && tabs.includes(id) ? { tabs: [id], front: id } : undefined),
    /** A button's press opens its panel, and closes it once it is in front. Opened from the keyboard, it has the focus next. */
    press: (id: PanelId, detail: number) => {
      if (open === id) return drop(id);
      show(id);
      if (detail === 0) requestAnimationFrame(() => body.current?.focus({ preventScroll: true }));
    },
    close,
    /** A drag of the card's edge shut it, or opened it again. */
    slide: (up: boolean) => put(up),
    width,
    limits: [PANEL_LIMITS[0], Math.min(PANEL_LIMITS[1], room)] as const,
    setWidth,
    /** The room the card takes from the page: none on a phone, where it is over it. */
    taken: up && !phone ? width + 16 : 0,
    buttons,
    body,
  };
}
export type OfPage = ReturnType<typeof usePagePanels>;

/** The bar, where Canvas and Pages have theirs (packages/ui/src/kit/kit.css .bar): a button is lit while its panel is open. Beside an open panel it moves over with the page. */
export function PageBar({ panels }: { panels: OfPage }) {
  return (
    <div
      className="page-bar absolute z-1 top-[calc(var(--header-h)_+_7px)] motion-safe:[transition:right_300ms_var(--kit-ease)] [.shell:has(.panel-edge[data-sizing=drag])_&]:[transition:none]"
      style={{ right: panels.taken + 8 }}
    >
      <PanelButtons panels={panels} />
    </div>
  );
}

/** Customize and Apps, in a pill. */
export function PanelButtons({ panels }: { panels: OfPage }) {
  return (
    <div className={floatBar}>
      {PANELS.map(({ id, label, icon }) => (
        <IconButton
          key={id}
          ref={(el) => void (panels.buttons.current[id] = el)}
          icon={icon}
          label={label}
          tip={label}
          className={barFocus}
          aria-pressed={panels.open === id}
          onClick={(e) => panels.press(id, e.detail)}
        />
      ))}
    </div>
  );
}

/** One of a page's panels. `scroll` false: what is in it scrolls itself. */
export interface PanelItem extends PanelTab<PanelId> {
  scroll?: false;
  body: ReactNode;
}

/** A page's panels: Customize and Apps, after its own (`own`). `children`: what Customize has of the page's. `apps`: undefined until they are read. */
export function PagePanels({ panels, own = [], apps, onPick, children }: { panels: OfPage; own?: PanelItem[]; apps: Thing[] | undefined; onPick: (app: Thing) => void; children?: ReactNode }) {
  return (
    <PanelCard
      panels={panels}
      items={[...own, ...PANELS.map((p): PanelItem => ({ ...p, body: p.id === "apps" ? <AppsList apps={apps} onPick={onPick} /> : <Customize>{children}</Customize> }))]}
    />
  );
}

/** The card the open ones share, under their tabs and its Close. Escape closes it too. One behind another keeps what was done in it. */
export function PanelCard({ panels, items }: { panels: OfPage; items: PanelItem[] }) {
  const clear = useSyncExternalStore(onThemeChanged, glassParts).panels;
  const tabs = panels.tabs.flatMap((id) => items.find((i) => i.id === id) ?? []);
  const label = tabs.find((t) => t.id === panels.front)?.label ?? "Panel";
  return (
    <UnderPanel at="right" clear={clear} sheet={panels.phone} label={label} open={!!panels.open} onOpen={panels.slide} width={panels.width} limits={panels.limits} onWidth={panels.setWidth}>
      <div
        ref={panels.body}
        className="flex-1 min-h-0 flex flex-col outline-none"
        tabIndex={-1}
        onKeyDown={(e) => {
          if (e.key !== "Escape" || e.defaultPrevented) return;
          e.preventDefault();
          panels.close();
        }}
      >
        <header className="flex-none h-11 flex items-center gap-1 px-2">
          <PanelTabs tabs={tabs} value={panels.front} more={items.filter((i) => !panels.tabs.includes(i.id))} onChange={panels.show} onAdd={panels.add} onClose={panels.drop} />
          <div className={flatBar}>
            <IconButton icon="cancel-01" label="Close" tip="Close" className={barFocus} onClick={panels.close} />
          </div>
        </header>
        {tabs.map(({ id, label, scroll, body }) => (
          <div key={id} role="tabpanel" aria-label={label} hidden={id !== panels.front} className={`flex-1 min-h-0 ${scroll === false ? "" : "overflow-y-auto [overscroll-behavior:contain] [scrollbar-width:thin] px-2 pb-2"}`}>
            {body}
          </div>
        ))}
      </div>
    </UnderPanel>
  );
}

/** Every app the person has, in Home's order. `apps` is undefined until they are read. */
function AppsList({ apps, onPick }: { apps: Thing[] | undefined; onPick: (app: Thing) => void }) {
  const store = useStorePlace().name;
  return (
    <>
      {apps?.length === 0 && <p className="m-0 py-1 px-2 text-ui leading-ui text-kit-ink-2">No apps yet. Find some in {store}.</p>}
      <ul className="list-none m-0 p-0 grid grid-cols-[repeat(auto-fill,minmax(84px,1fr))] gap-1 [--icon:48px]">
        {apps?.map((app) => (
          <li key={app.key} className="min-w-0">
            <Tile thing={app} onPick={() => onPick(app)} />
          </li>
        ))}
      </ul>
    </>
  );
}

export function SwitchRow({ label, on, onChange }: { label: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="flex items-center justify-between gap-3 min-h-9 text-ui leading-ui cursor-pointer">
      {label}
      <input type="checkbox" role="switch" className={switchToggle} checked={on} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

const sectionName = "m-0 text-ui leading-ui font-normal text-kit-ink-2";

/** One of a few, in a row, as the account menu's theme toggle is (HeaderMenus.tsx), with each choice's name; in a narrow panel the names alone. Radios, so the arrow keys move the choice, and it shows at once. */
export function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly { value: T; label: string; icon?: IconName }[]; onChange: (to: T) => void }) {
  const group = useId();
  return (
    <section className="@container flex flex-col gap-2" aria-labelledby={group}>
      <h3 id={group} className={sectionName}>{label}</h3>
      <div className="flex gap-0.5 p-0.5 rounded-full bg-muted" role="radiogroup" aria-labelledby={group}>
        {options.map((o) => (
          <label key={o.value} className="relative flex-1 flex items-center justify-center gap-1.5 h-7 rounded-full text-ink-subtle text-ui leading-ui cursor-pointer [transition:color_150ms_var(--kit-ease)] hover:text-ink has-checked:text-ink has-checked:bg-popover has-checked:[box-shadow:0_0_0_1px_var(--line),0_1px_2px_rgb(0_0_0_/_0.06)] [&>svg]:flex-none [&>svg]:@max-[230px]:hidden">
            <input type="radio" className="absolute opacity-0 pointer-events-none" name={group} checked={value === o.value} onChange={() => onChange(o.value)} />
            {o.icon && <Icon name={o.icon} size={14} />}
            {o.label}
          </label>
        ))}
      </div>
    </section>
  );
}

/** What changes the look of Alto, its theme, the background, the sidebar and what is of glass, and then the page's own (`children`). */
function Customize({ children }: { children: ReactNode }) {
  const group = useId();
  const motion = useSyncExternalStore(onThemeChanged, backgroundMotion);
  const glassGroup = useId();
  const glass = useSyncExternalStore(onThemeChanged, glassParts);
  const floats = useSyncExternalStore(onThemeChanged, sidebarFloats);
  const phone = useIsMobile();
  const shown = useSyncExternalStore(onThemeChanged, theme);
  return (
    <div className="px-2 flex flex-col gap-6">
      <Choice label="Theme" value={shown} options={THEMES} onChange={setTheme} />
      <section className="flex flex-col gap-2" aria-labelledby={group}>
        <h3 id={group} className={sectionName}>Background, on Home and new tabs</h3>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(76px,1fr))] gap-3 p-px" role="radiogroup" aria-labelledby={group}>
          {BACKGROUNDS.map((b) => (
            <BackgroundChoice key={b.value} choice={b} group={group} />
          ))}
        </div>
        <SwitchRow label="Motion" on={motion} onChange={setBackgroundMotion} />
      </section>
      {/* A phone has a menu for a sidebar. */}
      {!phone && (
        <Choice
          label="Sidebar"
          value={floats ? "floating" : "flat"}
          options={[
            { value: "flat", label: "Flat" },
            { value: "floating", label: "Floating" },
          ]}
          onChange={(to) => setSidebarFloats(to === "floating")}
        />
      )}
      <section aria-labelledby={glassGroup}>
        <h3 id={glassGroup} className={sectionName}>Glass</h3>
        {GLASS.filter((part) => !(phone && part.value === "sidebar")).map((part) => (
          <SwitchRow key={part.value} label={part.label} on={glass[part.value]} onChange={(on) => setGlass(part.value, on)} />
        ))}
      </section>
      {children}
    </div>
  );
}

/** Home's panels, for what is on Home itself (pages/Dashboard.tsx). */
const HomePanelsContext = createContext<OfPage | null>(null);
export const HomePanelsProvider = HomePanelsContext.Provider;
export const useHomePanels = () => useContext(HomePanelsContext);

/** What the shell knows of the panels of the pane in front, where that is a page of its own (tab-ids.ts isPagePane): the room the open one takes, and whether it is a sheet. `frame`: the page is an app's own, which has none. */
export interface PanePanels {
  taken: number;
  sheet: boolean;
  frame?: boolean;
}
/** That page says it here as it changes, so the assistant's button in the corner keeps clear of them (Layout.tsx). */
export const TellPanePanels = createContext<(now: PanePanels) => void>(() => {});

/**
 * The place beside the shell's own page in front, for a panel of that page's (BesidePage): over the window from Alto's sidebar to
 * the assistant's panel, and what tells the shell (Layout.tsx) how much room the panel takes there. Undefined for a page
 * that isn't in front: a tab's picture (LiveTab.tsx), or under all tabs.
 */
export const BesidePageContext = createContext<{ place: HTMLElement; tell: (now: PanePanels) => void } | undefined>(undefined);

const BESIDE_WIDTH = 360;
const BESIDE_LIMITS = [280, 560] as const;

/**
 * One panel beside the page, as Home's are: the page moves over for it, a drag of its edge sizes it, and Close and Escape
 * put it away. On a phone, or where the page would be left too little, it is a sheet over the page's foot. How wide it
 * is is kept under `name`.
 */
export function BesidePage({ name, title, label, open, onClose, onOpen, children }: { name: string; /** What its head says. */ title: string; label: string; open: boolean; onClose: () => void; /** A drag that shut it opened it again. */ onOpen: () => void; children: ReactNode }) {
  const at = useContext(BesidePageContext);
  const place = at?.place;
  const clear = useSyncExternalStore(onThemeChanged, glassParts).panels;
  const mobile = useIsMobile();
  const [room, setRoom] = useState(Infinity);
  const [kept, setWidth] = useKept(`alto:${name}-width`, BESIDE_WIDTH);
  useLayoutEffect(() => {
    if (!place) return;
    const read = () => setRoom(place.clientWidth - 16 - PAGE_LEAST);
    read();
    const sizes = new ResizeObserver(read);
    sizes.observe(place);
    return () => sizes.disconnect();
  }, [place]);
  const sheet = mobile || room < BESIDE_LIMITS[0];
  const width = Math.min(kept, Math.max(BESIDE_LIMITS[0], room));
  const taken = open && !sheet ? width + 16 : 0;
  const tell = at?.tell;
  useLayoutEffect(() => tell?.({ taken, sheet: open && sheet }), [tell, taken, open, sheet]);
  useLayoutEffect(() => () => tell?.({ taken: 0, sheet: false }), [tell]);
  // Opened from the keyboard, it has the focus next; closed, what opened it has it again.
  const body = useRef<HTMLDivElement>(null);
  const from = useRef<Element | null>(null);
  useEffect(() => {
    if (!open) return;
    from.current = document.activeElement;
    if (from.current?.matches(":focus-visible")) body.current?.focus({ preventScroll: true });
  }, [open]);
  const close = () => {
    onClose();
    if (from.current instanceof HTMLElement && from.current.isConnected) from.current.focus({ preventScroll: true });
  };
  if (!place) return null;
  return createPortal(
    <UnderPanel at="right" clear={clear} sheet={sheet} label={label} open={open} onOpen={(on) => (on ? onOpen() : onClose())} width={width} limits={[BESIDE_LIMITS[0], Math.max(BESIDE_LIMITS[0], Math.min(BESIDE_LIMITS[1], room))]} onWidth={setWidth} className={sheet ? "h-[80%] max-h-[80%]!" : ""}>
      <div
        ref={body}
        className="flex-1 min-h-0 flex flex-col outline-none"
        tabIndex={-1}
        onKeyDown={(e) => {
          // A dialog or a menu opened from it has the first Escape.
          if (e.key !== "Escape" || e.defaultPrevented || (e.target as Element).closest("dialog, [popover]")) return;
          e.preventDefault();
          close();
        }}
      >
        <header className="flex-none h-11 flex items-center justify-between pl-4 pr-2 text-ui leading-ui font-book">
          {title}
          <div className={flatBar}>
            <IconButton icon="cancel-01" label="Close" tip="Close" className={barFocus} onClick={close} />
          </div>
        </header>
        {children}
      </div>
    </UnderPanel>,
    place,
  );
}

/** How Home shows its apps (lib/home-view.ts), in its Customize: as icons or a list, their order, and their size, which a phone's icons don't have. */
function HomeChoices() {
  const phone = useIsMobile();
  const view = useHomeView();
  // This device's Home from before it was joined with the person's others, for a while (lib/home-sync.ts).
  const [earlier, setEarlier] = useState(false);
  useEffect(() => void earlierHome().then((e) => setEarlier(!!e), () => {}), []);
  return (
    <>
      <Choice
        label="Show apps as"
        value={view.show}
        options={[
          { value: "grid", label: "Icons", icon: "grid-view" },
          { value: "list", label: "List", icon: "left-to-right-list-bullet" },
        ]}
        onChange={(show) => setHomeView({ show })}
      />
      <Choice
        label="Sort by"
        value={view.sort}
        options={[
          { value: "manual", label: "Your order" },
          { value: "name", label: "Name" },
        ]}
        onChange={(sort) => setHomeView({ sort })}
      />
      {!(phone && view.show === "grid") && (
        <Choice
          label="Icon size"
          value={view.size}
          options={[
            { value: "small", label: "Small" },
            { value: "medium", label: "Medium" },
            { value: "large", label: "Large" },
          ]}
          onChange={(size) => setHomeView({ size })}
        />
      )}
      {earlier && (
        <Button outlined onClick={() => void restoreEarlier()}>
          Use this device&apos;s earlier Home
        </Button>
      )}
    </>
  );
}

/** Home's bar and panels, over the page as the shell's own are. `right`: the room the docked chat takes, which they are beside. */
export function HomeBar({ panels, right, bar }: { panels: OfPage; right: number; /** Not in all tabs, where the open panel is on its way out. */ bar: boolean }) {
  const apps = useApps();
  const { launch } = useOpenApp((e) => say(e instanceof Error ? e.message : String(e), true));
  return (
    <div
      className="absolute inset-y-0 left-0 overflow-hidden pointer-events-none [&>:not([inert],.pointer-events-none)]:pointer-events-auto motion-safe:[transition:right_300ms_var(--kit-ease)] [.shell:has(.panel-edge[data-sizing=drag])_&]:[transition:none]"
      style={{ right }}
    >
      {bar && <PageBar panels={panels} />}
      <PagePanels panels={panels} apps={apps && mine(apps).map(appThing)} onPick={(app) => launch(app.key.slice(appPin("").length))}>
        <HomeChoices />
      </PagePanels>
    </div>
  );
}
