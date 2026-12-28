// What a page over Home's wallpaper has at its top right, Home (Layout.tsx), a new tab's page (start/NewTabPane.tsx) and an app's start page (start/StartPane.tsx):
// a bar of buttons, as Canvas and Pages have theirs: Search, which opens over the window (QuickOpen.tsx), and two more, each with a panel beside the page, as Pages has its own
// (Panels.tsx UnderPanel). The open ones share one card, whose tabs are those buttons, in its top row. Customize changes Alto's theme, the background, which is one for them all, the top bar, the sidebar, what is of glass, and what is the
// page's own; Apps has every app there is. On a phone the card is a sheet over the page.
import { createContext, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentProps, type MouseEvent, type ReactNode, type Ref, type RefObject } from "react";
import { createPortal } from "react-dom";
import { listApps, onAppsChanged, setAppsOrder, type AppSummary } from "../lib/apps";
import { pickedApp, useAssistant } from "../lib/assistant";
import { mine } from "../lib/brought";
import { useStoreAccess } from "../lib/catalog";
import { openApp } from "../lib/files";
import { earlierHome, restoreEarlier } from "../lib/home-sync";
import { setHomeView, useHomeView } from "../lib/home-view";
import { removeAppsConfirm } from "../lib/live-files";
import { appPin } from "../lib/pinned";
import { isExploreApp } from "../lib/public-apps";
import { removeSaid, useRemovals } from "../lib/remove-app";
import { failed, say } from "../lib/say";
import { useStorePlace } from "../lib/store-role";
import { BACKGROUNDS, GLASS, THEMES, backgroundMotion, glassParts, onThemeChanged, panelsFloat, setBackgroundMotion, setGlass, setPanelsFloat, setSidebarFloats, setTheme, setTopBarHides, sidebarFloats, theme, topBarHides } from "../lib/theme";
import { useTopBarCanHide } from "../lib/top-bar";
import { useKept } from "../lib/use-kept";
import { useOpenApp } from "../lib/use-open-app";
import { openQuickOpen } from "../sandbox/sandbox";
import { useOthers, type Other } from "../lib/use-others";
import { usePeek } from "alto-ui/kit/peek";
import { useAppActs, type Opens } from "./AppActs";
import { AppIcon } from "./AppIcon";
import { BackgroundChoice } from "./BackgroundChoice";
import { Button, IconButton } from "./Button";
import { ConfirmDialog } from "./HomeSheets";
import { Icon, type IconName } from "./Icon";
import { Menu, MenuItem, MenuSeparator } from "./Menu";
import { UnderPanel, useIsMobile } from "./Panels";
import type { Where } from "./QuickOpen";
import { useHomeDrag } from "./useHomeDrag";
import { barFocus, barInPanel, flatBar, floatBar, iconLift, switchToggle } from "./looks";
import { Tooltip } from "./Tooltip";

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
  return useMemo(() => listed?.filter((a) => !removing.has(a.id) && a.bundleId !== store && a.bundleId !== assistant && !isExploreApp(a.bundleId)), [listed, removing, store, assistant]);
}

// A thing's tile: its picture, as large as the list around it says (--icon), over its name.
const tile = `w-full h-auto flex flex-col items-center gap-2 pt-3 pb-2 px-1 border-0 rounded-[14px] bg-transparent text-ink text-ui leading-ui [font-family:inherit] font-normal outline-none active:bg-kit-press ${iconLift}`;

export function Tile({ thing, onPick, ...button }: { thing: Pick<Thing, "name" | "picture">; onPick: (e: MouseEvent) => void } & Pick<ComponentProps<"button">, "onContextMenu" | "onPointerDown">) {
  return (
    <button type="button" className={tile} onClick={onPick} {...button}>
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
 * A panel floats in over the page while the pointer rests on its button, as Alto's sidebar does on its toggle
 * (NavSidebar.tsx), until it has left both; a press keeps it open, and the page moves over. The buttons are its tabs:
 * a rest on another shows that one (`of`). `on`: no panel is open to stay.
 */
function usePanelPeek(on: boolean) {
  const [shut, setShut] = useState(false);
  useEffect(() => {
    if (shut) setShut(false);
  }, [shut]);
  const { peek, onRest: rests } = usePeek(on && !shut, ".page-panel, .panel-buttons");
  const [of, setOf] = useState<PanelId>("customize");
  const rest = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(rest.current), [on]);
  const onRest = (to: PanelId | undefined) => {
    clearTimeout(rest.current);
    if (to && peek === "in") rest.current = setTimeout(() => setOf(to), 200);
    else if (to) setOf(to);
    rests(!!to);
  };
  return { peeking: peek === "in", of, onRest, /** Its Close, or Escape. */ shut: () => setShut(true) };
}

/** The room a panel takes from the page beside it: a card has 8px on both its sides. */
const roomOf = (width: number, floats: boolean) => width + (floats ? 16 : 0);

/**
 * Which of `page`'s panels is open, one at a time in one card, and how wide the card is. Apps stays open, and the card as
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
  /** The ones opened since the card was, which keep what was done in them, and the one in front. A closed card keeps them: it shows them on its way out, and a drag can open it again. */
  const [{ tabs, front, earlier }, setTabs] = useState<{ tabs: PanelId[]; front: PanelId; earlier?: boolean }>({ tabs: ["apps"], front: "apps" });
  const [beside, setBeside] = useState(stays);
  const [sheet, setSheet] = useState(false);
  const [kept, setWidth] = useKept(`alto:${page}-apps-width`, PANEL_WIDTH);
  const width = Math.min(kept, Math.max(PANEL_LIMITS[0], room));
  const up = here && (phone ? sheet : beside);
  const open = up ? front : undefined;
  const { peeking, of, onRest, shut } = usePanelPeek(here && !phone && !up);
  if (peeking && front !== of) setTabs({ tabs: [of], front: of });
  const floats = useSyncExternalStore(onThemeChanged, panelsFloat);
  const buttons = useRef<Partial<Record<PanelId, HTMLButtonElement | null>>>({});
  const body = useRef<HTMLDivElement>(null);
  const put = (up: boolean, to: { tabs: PanelId[]; front: PanelId; earlier?: boolean } = { tabs, front }) => {
    setTabs(to);
    if (phone) return setSheet(up);
    setBeside(up);
    setStays(up && to.front === "apps");
  };
  /** Opens one, in the place of the one that is open. `earlier`: at the way back to the earlier Home (HomeChoices). */
  const show = (id: PanelId, earlier?: boolean) => put(true, { tabs: !(up || peeking) ? [id] : tabs.includes(id) ? tabs : [...tabs, id], front: id, earlier });
  const close = () => {
    if (peeking) return shut();
    put(false);
    buttons.current[front]?.focus({ preventScroll: true });
  };
  return {
    phone,
    /** The one in front. */
    open,
    tabs,
    front,
    earlier,
    /** Whether it is open, in front or not. */
    has: (id: PanelId) => up && tabs.includes(id),
    show,
    /** Closes any but this one. */
    only: (id: PanelId) => put(up && front === id),
    /** A button's press opens its panel, and closes it once it is in front. Opened from the keyboard, it has the focus next. */
    press: (id: PanelId, detail: number) => {
      if (open === id) return close();
      show(id);
      if (detail === 0) requestAnimationFrame(() => body.current?.focus({ preventScroll: true }));
    },
    close,
    /** A drag of the card's edge shut it, or opened it again. */
    slide: (up: boolean) => (peeking && !up ? shut() : put(up)),
    /** Its bar has Customize and Apps: a preview's hasn't. */
    hasBar: page !== "preview",
    /** And Search before them: not on a new tab's page, which is a search itself. */
    hasSearch: page !== "new-tab",
    /** One is there for as long as the pointer is on it or its button. */
    peeking,
    onRest,
    width,
    limits: [PANEL_LIMITS[0], Math.min(PANEL_LIMITS[1], room)] as const,
    setWidth,
    /** The room the card takes from the page: none on a phone, where it is over it. */
    taken: up && !phone ? roomOf(width, floats) : 0,
    /** The room it is over or has taken, which the assistant's button in the corner keeps clear of. */
    covers: peeking ? roomOf(width, true) : up && !phone ? roomOf(width, floats) : 0,
    buttons,
    body,
  };
}
export type OfPage = ReturnType<typeof usePagePanels>;

/** The bar, where Canvas and Pages have theirs (packages/ui/src/kit/kit.css .bar): a button is lit while its panel is open. It stays in its place, which is in an open panel's top row: its buttons are the panel's tabs. */
export function PageBar({ panels }: { panels: OfPage }) {
  return (
    <BarPlace within={(!!panels.open || panels.peeking) && !panels.phone}>
      <PanelButtons panels={panels} />
    </BarPlace>
  );
}

/** Where a page's bar is. `within`: in the open panel's top row (PanelHead). */
function BarPlace({ within, children }: { within: boolean; children: ReactNode }) {
  return <div className={`page-bar absolute z-1 desk:z-7 top-[calc(var(--header-h)_+_7px)] right-2 ${within ? barInPanel : ""}`}>{children}</div>;
}

/** A panel's top row: its name and its Close. `bar`: how many buttons the page's bar has in it, at its end, so Close is first; 0 where the bar isn't in it. */
function PanelHead({ title, bar, onClose }: { title: string; bar: number; onClose: () => void }) {
  return (
    <header className={`flex-none flex items-center gap-1 text-ui leading-ui font-book ${bar ? "h-9 mb-1 [[data-flat]_&]:h-[46px] [[data-flat]_&]:mb-0 pl-2" : "h-11 flex-row-reverse justify-between pl-4 pr-2"}`} style={bar ? { paddingRight: 10 + 30 * bar } : undefined}>
      <div className={flatBar}>
        <IconButton icon="cancel-01" label="Close" tip="Close" className={barFocus} onClick={onClose} />
      </div>
      {/* The buttons stay as the panel slides in under them, so the name comes once it is past them. */}
      <span className={`min-w-0 overflow-hidden text-ellipsis whitespace-nowrap ${bar ? "[transition:opacity_120ms_ease-out_200ms] [[inert]_&]:opacity-0 [[inert]_&]:[transition:none]" : ""}`}>{title}</span>
    </header>
  );
}

/** Search, over the window: no panel, so it stays shut while the pointer rests on it. */
function SearchButton() {
  return (
    <Tooltip side="left" shortcut="mod+k" trigger={<IconButton icon="search-01" label="Search" className={barFocus} onClick={openQuickOpen} />}>
      Search
    </Tooltip>
  );
}

/** Search, Customize and Apps, in a pill. */
function PanelButtons({ panels }: { panels: OfPage }) {
  return (
    <div className={`panel-buttons ${floatBar}`}>
      {panels.hasSearch && <SearchButton />}
      {PANELS.map((p) => (
        <PanelToggle key={p.id} ref={(el) => void (panels.buttons.current[p.id] = el)} of={p} open={(panels.open ?? (panels.peeking ? panels.front : undefined)) === p.id} onPress={(detail) => panels.press(p.id, detail)} onRest={panels.onRest} />
      ))}
    </div>
  );
}

/** A panel's button: the panel floats in while the pointer rests on it, and a press keeps it. */
function PanelToggle({ ref, of: { id, label, icon }, open, onPress, onRest }: { ref?: Ref<HTMLButtonElement>; of: (typeof PANELS)[number]; open: boolean; onPress: (detail: number) => void; onRest: (on: PanelId | undefined) => void }) {
  return (
    <Tooltip
      side="left"
      off={open}
      trigger={
        <IconButton
          ref={ref}
          icon={icon}
          label={label}
          className={barFocus}
          aria-pressed={open}
          onClick={(e) => onPress(e.detail)}
          onPointerEnter={(e) => e.pointerType === "mouse" && onRest(id)}
          onPointerLeave={() => onRest(undefined)}
        />
      }
    >
      {label}
    </Tooltip>
  );
}

const panelBody = "flex-1 min-h-0 overflow-y-auto [overscroll-behavior:contain] [scrollbar-width:thin] px-2 pb-2";

/** One of a page's panels. `scroll` false: what is in it scrolls itself. */
export interface PanelItem {
  id: PanelId;
  label: string;
  scroll?: false;
  body: ReactNode;
}

/** A page's panels: Customize and Apps, after its own (`own`). `children`: what Customize has of the page's. `open`: how the page opens an app that was picked. */
export function PagePanels({ panels, own = [], open, children }: { panels: OfPage; own?: PanelItem[]; open: (what: Opens) => void; children?: ReactNode }) {
  return (
    <PanelCard
      panels={panels}
      items={[...own, ...PANELS.map((p): PanelItem => ({ ...p, body: p.id === "apps" ? <AppsList open={open} /> : <Customize>{children}</Customize> }))]}
    />
  );
}

/** The card they share. Escape closes it too. One that another took the place of keeps what was done in it. */
export function PanelCard({ panels, items }: { panels: OfPage; items: PanelItem[] }) {
  const clear = useSyncExternalStore(onThemeChanged, glassParts).panels;
  const floats = useSyncExternalStore(onThemeChanged, panelsFloat);
  const tabs = panels.tabs.flatMap((id) => items.find((i) => i.id === id) ?? []);
  const label = tabs.find((t) => t.id === panels.front)?.label ?? "Panel";
  return (
    <div className="page-panel contents">
      <UnderPanel at="right" clear={clear} sheet={panels.phone} floating={panels.peeking} flat={!panels.phone && !panels.peeking && !floats} label={label} open={!!panels.open || panels.peeking} onOpen={panels.slide} width={panels.width} limits={panels.limits} onWidth={panels.setWidth}>
        <div
          ref={panels.body}
          className="flex-1 min-h-0 flex flex-col outline-none"
          tabIndex={-1}
          onKeyDown={(e) => {
            // A dialog or a menu opened from it has the first Escape.
            if (e.key !== "Escape" || e.defaultPrevented || (e.target as Element).closest("dialog, [popover]")) return;
            e.preventDefault();
            panels.close();
          }}
        >
          <PanelHead title={label} bar={panels.hasBar && !panels.phone ? PANELS.length + (panels.hasSearch ? 1 : 0) : 0} onClose={panels.close} />
          {tabs.map(({ id, label, scroll, body }) => (
            <div key={id} role="tabpanel" aria-label={label} hidden={id !== panels.front} className={scroll === false ? "flex-1 min-h-0" : panelBody}>
              {body}
            </div>
          ))}
        </div>
      </UnderPanel>
    </div>
  );
}

const appsGrid = "list-none m-0 p-0 grid grid-cols-[repeat(auto-fill,minmax(84px,1fr))] gap-1 [--icon:48px] [&>li.is-dragging]:opacity-35 [&>li.is-lifted_.icon-tile]:[transform:scale(1.08)]";

/**
 * Every app there is: the person's, in Home's order, which a drag here changes too, then the ones they haven't added.
 * A right-click, or a touch held still, opens an app's menu.
 */
function AppsList({ open }: { open: (what: Opens) => void }) {
  const listed = useApps();
  const apps = useMemo(() => listed && mine(listed), [listed]);
  const { others } = useOthers(apps);
  const store = useStorePlace().name;
  const storeShown = useStoreAccess();
  const [menu, setMenu] = useState<{ of: string; x: number; y: number } | null>(null);
  const [ask, setAsk] = useState<{ title: string; text: string; action: string; run: () => void }>();
  const [adding, setAdding] = useState<string[]>([]);
  // Where a drag has put them, till the list is read again with that saved.
  const [moved, setMoved] = useState<string[] | null>(null);
  useEffect(() => setMoved(null), [apps]);
  const order = moved ?? apps?.map((a) => a.id) ?? [];
  const drag = useHomeDrag({
    layout: order,
    picked: [],
    onLift: (of, x, y) => setMenu({ of, x, y }),
    onDragStart: () => setMenu(null),
    onMove: setMoved,
    onDrop: (next, changed) => {
      setMoved(changed ? next : null);
      if (changed) void setAppsOrder(next, storeShown).catch((e) => (setMoved(null), failed(e)));
    },
  });
  const openMine = (app: AppSummary) => open(() => openApp(app.id));
  const acts = useAppActs(apps ?? [], { openApp: openMine, open, fail: failed });
  const add = async ({ did, name, add }: Other) => {
    if (adding.includes(did)) return;
    setAdding((dids) => [...dids, did]);
    say(`Adding ${name}…`);
    await add().then(() => say(`${name} added`), failed);
    setAdding((dids) => dids.filter((d) => d !== did));
  };
  const remove = async (app: AppSummary) => {
    const { local, ...words } = await removeAppsConfirm([app]);
    setAsk({ ...words, run: () => void removeSaid([{ id: app.id, local: local[0]!, install: app.install }]) });
  };
  const at = (of: string) => (e: MouseEvent) => {
    e.preventDefault();
    setMenu({ of, x: e.clientX, y: e.clientY });
  };
  const app = apps?.find((a) => a.id === menu?.of);
  const other = others.find((o) => o.did === menu?.of);
  return (
    <>
      {apps?.length === 0 && !others.length && <p className="m-0 py-1 px-2 text-ui leading-ui text-kit-ink-2">No apps yet. Find some in {store}.</p>}
      <ul ref={drag.grid} className={appsGrid} aria-label="Your apps">
        {order.flatMap((id) => {
          const app = apps?.find((a) => a.id === id);
          return app
            ? [
                <li key={id} data-id={id} className="min-w-0">
                  <Tile thing={appThing(app)} onPick={(e) => !drag.consumeClick(e.detail) && openMine(app)} onPointerDown={(e) => drag.onPointerDown(id, e)} onContextMenu={at(id)} />
                </li>,
              ]
            : [];
        })}
      </ul>
      {others.length > 0 && (
        <section aria-labelledby="apps-others">
          <h3 id="apps-others" className={`${sectionName} px-2 pt-5 pb-1`}>Not added yet</h3>
          <ul className={appsGrid}>
            {others.map((o) => (
              <li key={o.did} className="min-w-0">
                <Tile thing={{ name: o.name, picture: <AppIcon name={o.name} icon={o.icon} appKey={o.did} /> }} onPick={() => open(o.open)} onContextMenu={at(o.did)} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {menu && (app || other) && (
        <Menu label={(app ?? other)!.name} x={menu.x} y={menu.y} onClose={() => setMenu(null)}>
          {app ? (
            <>
              {acts.items(app)}
              <MenuSeparator />
              <MenuItem icon="delete-02" danger onClick={() => void remove(app).catch(failed)}>
                Remove
              </MenuItem>
            </>
          ) : (
            <>
              <MenuItem icon="arrow-up-right-01" onClick={() => open(other!.open)}>
                Open
              </MenuItem>
              <MenuItem icon="add-01" onClick={() => void add(other!)}>
                Add to your apps
              </MenuItem>
            </>
          )}
        </Menu>
      )}
      {acts.info}
      {ask && <ConfirmDialog title={ask.title} text={ask.text} action={ask.action} onClose={() => setAsk(undefined)} onConfirm={() => (ask.run(), setAsk(undefined))} />}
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

/** What changes the look of Alto, its theme, the background, the top bar, the sidebar and what is of glass, and then the page's own (`children`). */
function Customize({ children }: { children?: ReactNode }) {
  const group = useId();
  const motion = useSyncExternalStore(onThemeChanged, backgroundMotion);
  // An app in Alto's place shows its own icon there, which is not of glass.
  const own = !pickedApp(useAssistant());
  const glassGroup = useId();
  const glass = useSyncExternalStore(onThemeChanged, glassParts);
  const floats = useSyncExternalStore(onThemeChanged, sidebarFloats);
  const canHide = useTopBarCanHide();
  const barHides = useSyncExternalStore(onThemeChanged, topBarHides);
  const cards = useSyncExternalStore(onThemeChanged, panelsFloat);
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
      {canHide && (
        <div className="flex flex-col gap-2">
          <Choice
            label="Top bar"
            value={barHides ? "hidden" : "shown"}
            options={[
              { value: "shown", label: "Shown" },
              { value: "hidden", label: "Hidden" },
            ]}
            onChange={(to) => setTopBarHides(to === "hidden")}
          />
          {barHides && <p className="m-0 text-kit-ink-2 text-ui leading-ui">Point at the top of the window to see it</p>}
        </div>
      )}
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
      {!phone && (
        <Choice
          label="Customize and Apps"
          value={cards ? "floating" : "flat"}
          options={[
            { value: "flat", label: "Flat" },
            { value: "floating", label: "Floating" },
          ]}
          onChange={(to) => setPanelsFloat(to === "floating")}
        />
      )}
      <section aria-labelledby={glassGroup}>
        <h3 id={glassGroup} className={sectionName}>Glass</h3>
        {GLASS.filter((part) => !(phone && part.value === "sidebar") && (own || part.value !== "ask")).map((part) => (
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
  /** What it is over too, while it floats over the page; `taken` where it says nothing. */
  covers?: number;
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
 * is is kept under `name`. `customize`: the page has Search's button and Customize's at its top, which opens Customize in the same
 * panel, in the place of the page's own, and the page's own takes it back as it opens.
 */
export function BesidePage({ name, title, label, open, onClose, onOpen, customize = false, children }: { name: string; /** What its head says. */ title: string; label: string; open: boolean; onClose: () => void; /** A drag that shut it opened it again. */ onOpen: () => void; customize?: boolean; children: ReactNode }) {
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
  /** Customize: `front` while it is what is drawn, also as it leaves; `kept` once it was pressed. */
  const [own, setOwn] = useState({ front: false, kept: false });
  const { peeking, onRest, shut } = usePanelPeek(customize && !!place && !sheet && !open && !own.kept);
  if (open && own.front) setOwn({ front: false, kept: false });
  else if (peeking && !own.front) setOwn({ front: true, kept: false });
  const customizing = customize && own.kept;
  const up = open || customizing;
  const floats = useSyncExternalStore(onThemeChanged, panelsFloat);
  const taken = up && !sheet ? roomOf(width, floats) : 0;
  const covers = peeking ? roomOf(width, true) : taken;
  const tell = at?.tell;
  useLayoutEffect(() => tell?.({ taken, covers, sheet: up && sheet }), [tell, taken, covers, up, sheet]);
  useLayoutEffect(() => () => tell?.({ taken: 0, sheet: false }), [tell]);
  // Opened from the keyboard, it has the focus next; closed, what opened it has it again.
  const body = useRef<HTMLDivElement>(null);
  const from = useRef<Element | null>(null);
  useEffect(() => {
    if (!up) return;
    from.current = document.activeElement;
    if (from.current?.matches(":focus-visible")) body.current?.focus({ preventScroll: true });
  }, [up]);
  const press = () => {
    if (open) onClose();
    setOwn({ front: true, kept: !own.kept });
  };
  const away = () => (peeking ? shut() : own.front ? setOwn({ front: true, kept: false }) : onClose());
  const close = () => {
    away();
    if (peeking) return;
    if (from.current instanceof HTMLElement && from.current.isConnected) from.current.focus({ preventScroll: true });
  };
  if (!place) return null;
  return createPortal(
    <>
      {customize && (
        <BarPlace within={(up || peeking) && !sheet}>
          <div className={`panel-buttons ${floatBar}`}>
            <SearchButton />
            <PanelToggle of={PANELS[0]} open={customizing || peeking} onPress={press} onRest={onRest} />
          </div>
        </BarPlace>
      )}
      <div className="page-panel contents">
        <UnderPanel at="right" clear={clear} sheet={sheet} floating={peeking} flat={!sheet && !peeking && !floats} label={own.front ? PANELS[0].label : label} open={up || peeking} onOpen={(on) => (!on ? away() : own.front ? setOwn({ front: true, kept: true }) : onOpen())} width={width} limits={[BESIDE_LIMITS[0], Math.max(BESIDE_LIMITS[0], Math.min(BESIDE_LIMITS[1], room))]} onWidth={setWidth} className={sheet ? "h-[80%] max-h-[80%]!" : ""}>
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
            <PanelHead title={own.front ? PANELS[0].label : title} bar={customize && !sheet ? 2 : 0} onClose={close} />
            {own.front ? (
              <div className={panelBody}>
                <Customize />
              </div>
            ) : (
              children
            )}
          </div>
        </UnderPanel>
      </div>
    </>,
    place,
  );
}

/** How Home shows its apps (lib/home-view.ts), in its Customize: as icons or a list, their order, and their size, which a phone's icons don't have. */
function HomeChoices({ panels }: { panels: OfPage }) {
  const phone = useIsMobile();
  const view = useHomeView();
  // This device's Home from before it was joined with the person's others, for a while (lib/home-sync.ts).
  const [earlier, setEarlier] = useState(false);
  useEffect(() => {
    const read = () => void earlierHome().then((e) => setEarlier(!!e), () => {});
    read();
    return onAppsChanged(read);
  }, []);
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (panels.earlier) back.current?.focus();
  }, [panels.earlier, earlier]);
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
        <Button ref={back} outlined onClick={() => void restoreEarlier().catch(failed)}>
          Use earlier Home on all devices
        </Button>
      )}
    </>
  );
}

/** Home's bar and panels, in the layer over the page (Layout.tsx). */
export function HomeBar({ panels, bar }: { panels: OfPage; /** Not in all tabs, where the open panel is on its way out. */ bar: boolean }) {
  const { goFromHere } = useOpenApp(failed);
  return (
    <>
      {bar && <PageBar panels={panels} />}
      <PagePanels panels={panels} open={(what) => void what().then(goFromHere(), failed)}>
        <HomeChoices panels={panels} />
      </PagePanels>
    </>
  );
}
