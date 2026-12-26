// What a page over Home's wallpaper has at its top right, Home (Layout.tsx) and a new tab's page (start/NewTabPane.tsx):
// a bar of two buttons, as Canvas and Pages have theirs, each with a panel beside the page, as Pages has its own
// (Panels.tsx UnderPanel). Customize changes Alto's theme, the background, which is one for both pages, the sidebar, what is of glass, and what is the
// page's own; Apps has every app there is. One is open at a time, and on a phone each is a sheet over the page.
import { createContext, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type Ref, type RefObject } from "react";
import { listApps, onAppsChanged, type AppSummary } from "../lib/apps";
import { useAssistant } from "../lib/assistant";
import { mine } from "../lib/brought";
import { openApp } from "../lib/files";
import { earlierHome, restoreEarlier } from "../lib/home-sync";
import { setHomeView, useHomeView } from "../lib/home-view";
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
import type { Where } from "./QuickOpen";
import { flatBar, floatBar, switchToggle } from "./looks";

export type Thing = { key: string; name: string; picture: ReactNode; open: () => Promise<Where | undefined> };

/** A pinned app's key among the pins (lib/pinned.ts), beside the files' own keys, as the sidebar has it. */
export const appPin = (id: string) => `app:${id}`;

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

/** A bar's button with the focus has the hover's ground, and no ring, as the kit's have. */
const barFocus = "[&&]:focus-visible:outline-none [&:focus-visible:not([aria-pressed='true'])]:bg-kit-hover";

/** What is in a panel beside the page, under its name and its Close. Escape closes it too. */
function PanelBody({ title, onClose, ref, children }: { title: string; onClose: () => void; ref: Ref<HTMLDivElement>; children: ReactNode }) {
  return (
    <div
      ref={ref}
      className="flex-1 min-h-0 flex flex-col outline-none"
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        onClose();
      }}
    >
      <header className="flex-none h-11 flex items-center pl-4 pr-2">
        <h2 className="flex-1 min-w-0 m-0 text-body leading-body font-medium">{title}</h2>
        <div className={flatBar}>
          <IconButton icon="cancel-01" label="Close" tip="Close" onClick={onClose} />
        </div>
      </header>
      <div className="flex-1 min-h-0 overflow-y-auto [overscroll-behavior:contain] [scrollbar-width:thin] px-2 pb-2">{children}</div>
    </div>
  );
}

const PANELS = [
  { id: "customize", label: "Customize", icon: "magic-wand-01" },
  { id: "apps", label: "Apps", icon: "grid-view" },
] as const satisfies { id: string; label: string; icon: IconName }[];
type PanelId = (typeof PANELS)[number]["id"];

/**
 * Which of `page`'s two panels is open, and how wide they are. Apps stays open, and both as wide as they were left, on
 * this device, as Pages keeps its own; on a phone, or where the page (`pane`) would be left too little, it is a sheet, which
 * never comes up by itself. `here`: the page is there.
 */
export function usePagePanels(page: "home" | "new-tab", pane: RefObject<HTMLElement | null>, here = true) {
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
  const [beside, setBeside] = useKept(`alto:${page}-apps`, false);
  const [sheet, setSheet] = useState(false);
  const [customizing, setCustomizing] = useState(false);
  const [kept, setWidth] = useKept(`alto:${page}-apps-width`, PANEL_WIDTH);
  const width = Math.min(kept, Math.max(PANEL_LIMITS[0], room));
  const open: PanelId | undefined = !here ? undefined : customizing ? "customize" : (phone ? sheet : beside) ? "apps" : undefined;
  const buttons = useRef<Partial<Record<PanelId, HTMLButtonElement | null>>>({});
  const bodies = useRef<Partial<Record<PanelId, HTMLDivElement | null>>>({});
  const show = (id: PanelId | undefined) => {
    setCustomizing(id === "customize");
    (phone ? setSheet : setBeside)(id === "apps");
  };
  return {
    phone,
    open,
    show,
    /** Opens or closes one. Opened from the keyboard, it has the focus next. */
    press: (id: PanelId, detail: number) => {
      show(open === id ? undefined : id);
      if (open !== id && detail === 0) requestAnimationFrame(() => bodies.current[id]?.focus({ preventScroll: true }));
    },
    close: (id: PanelId) => {
      show(undefined);
      buttons.current[id]?.focus({ preventScroll: true });
    },
    width,
    limits: [PANEL_LIMITS[0], Math.min(PANEL_LIMITS[1], room)] as const,
    setWidth,
    /** The room the open one takes from the page: none on a phone, where it is over it. */
    taken: open && !phone ? width + 16 : 0,
    buttons,
    bodies,
  };
}
export type OfPage = ReturnType<typeof usePagePanels>;

/** The bar, where Canvas and Pages have theirs (packages/ui/src/kit/kit.css .bar): a button is lit while its panel is open. Beside an open panel it moves over with the page. */
export function PageBar({ panels }: { panels: OfPage }) {
  return (
    <div
      className={`${floatBar} page-bar absolute z-1 top-[calc(var(--header-h)_+_7px)] motion-safe:[transition:right_300ms_var(--kit-ease)] [.shell:has(.panel-edge[data-sizing=drag])_&]:[transition:none]`}
      style={{ right: panels.taken + 8 }}
    >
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

/** The two panels. `children`: what Customize has of the page's own. `apps`: undefined until they are read. */
export function PagePanels({ panels, apps, onPick, children }: { panels: OfPage; apps: Thing[] | undefined; onPick: (app: Thing) => void; children: ReactNode }) {
  const clear = useSyncExternalStore(onThemeChanged, glassParts).panels;
  return PANELS.map(({ id, label }) => (
    <UnderPanel key={id} at="right" clear={clear} sheet={panels.phone} label={label} open={panels.open === id} onOpen={(to) => panels.show(to ? id : undefined)} width={panels.width} limits={panels.limits} onWidth={panels.setWidth}>
      <PanelBody ref={(el) => void (panels.bodies.current[id] = el)} title={label} onClose={() => panels.close(id)}>
        {id === "apps" ? <AppsList apps={apps} onPick={onPick} /> : <Customize>{children}</Customize>}
      </PanelBody>
    </UnderPanel>
  ));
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

/** What the shell knows of the new tab's panels, which are the page's own: the room the open one takes, and whether it is a sheet. */
export interface NewTabPanels {
  taken: number;
  sheet: boolean;
}
/** The new tab's page says it here as it changes, so the assistant's button in the corner keeps clear of them (Layout.tsx). */
export const TellNewTabPanels = createContext<(now: NewTabPanels) => void>(() => {});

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
