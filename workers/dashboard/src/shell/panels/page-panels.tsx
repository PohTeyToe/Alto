// The panels beside a page of the shell's, as Pages has its own (panels.tsx UnderPanel): an app's start page (apps/start/start-pane.tsx) has
// App info, Updates, Tools and New, which share one card, and Explore has an app's info (BesidePage). On a phone the card is
// a sheet over the page. And the rows a panel is made of (SwitchRow, Choice), which Customize has too (more-panel.tsx).
import { createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { glassParts, onThemeChanged, panelsFloat } from "../../lib/theme";
import { useKept } from "../../platform/storage/use-kept";
import { IconButton } from "../../components/button";
import { Icon, type IconName } from "../../components/icon";
import { UnderPanel, useIsMobile } from "../../components/panels";
import { barFocus, flatBar, switchToggle } from "../../components/looks";

/** How wide a panel is at first, as Pages' panels are, and the least and the most a drag of its edge makes it. */
const PANEL_WIDTH = 296;
const PANEL_LIMITS = [200, 480] as const;
/** The least the page keeps beside it: with less, the panel is a sheet, as on a phone. */
const PAGE_LEAST = 320;

/** A start page's own (apps/start/start-pane.tsx). */
export type PanelId = "info" | "updates" | "tools" | "new";

/** The room a panel takes from the page beside it: a card has 8px on both its sides. */
export const roomOf = (width: number, floats: boolean) => width + (floats ? 16 : 0);

/**
 * Which of a start page's panels is open, one at a time in one card, and how wide the card is: as wide as it was left, on
 * this device, as Pages keeps its own. On a phone, or where the page (`pane`) would be left too little, it is a sheet.
 * `page`: a preview's width is kept apart.
 */
export function usePagePanels(page: "start" | "preview", pane: RefObject<HTMLElement | null>) {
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
  /** The ones opened since the card was, which keep what was done in them, and the one in front. A closed card keeps them: it shows them on its way out, and a drag can open it again. */
  const [{ tabs, front }, setTabs] = useState<{ tabs: PanelId[]; front: PanelId }>({ tabs: [], front: "info" });
  const [up, setUp] = useState(false);
  const [kept, setWidth] = useKept(`alto:${page}-panel-width`, PANEL_WIDTH);
  const width = Math.min(kept, Math.max(PANEL_LIMITS[0], room));
  const open = up ? front : undefined;
  const floats = useSyncExternalStore(onThemeChanged, panelsFloat);
  const buttons = useRef<Partial<Record<PanelId, HTMLButtonElement | null>>>({});
  const body = useRef<HTMLDivElement>(null);
  /** Opens one, in the place of the one that is open. */
  const show = (id: PanelId) => {
    setTabs({ tabs: !up ? [id] : tabs.includes(id) ? tabs : [...tabs, id], front: id });
    setUp(true);
  };
  const close = () => {
    setUp(false);
    buttons.current[front]?.focus({ preventScroll: true });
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
    /** A button's press opens its panel, and closes it once it is in front. Opened from the keyboard, it has the focus next. */
    press: (id: PanelId, detail: number) => {
      if (open === id) return close();
      show(id);
      if (detail === 0) requestAnimationFrame(() => body.current?.focus({ preventScroll: true }));
    },
    close,
    /** Shuts it, or opens it again, as a drag of the card's edge does: the focus stays. */
    slide: setUp,
    width,
    limits: [PANEL_LIMITS[0], Math.min(PANEL_LIMITS[1], room)] as const,
    setWidth,
    /** The room the card takes from the page: none on a phone, where it is over it. */
    taken: up && !phone ? roomOf(width, floats) : 0,
    buttons,
    body,
  };
}
export type OfPage = ReturnType<typeof usePagePanels>;

/** A panel's top row: its name, and its Close at the end. */
export function PanelHead({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <header className="flex-none flex items-center justify-between gap-1 h-11 pl-4 pr-2 text-ui leading-ui font-book">
      <span className="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">{title}</span>
      <div className={flatBar}>
        <IconButton icon="cancel-01" label="Close" tip="Close" className={barFocus} onClick={onClose} />
      </div>
    </header>
  );
}

export const panelBody = "flex-1 min-h-0 overflow-y-auto [overscroll-behavior:contain] [scrollbar-width:thin] px-2 pb-2";

/** One of a page's panels. `scroll` false: what is in it scrolls itself. */
export interface PanelItem {
  id: PanelId;
  label: string;
  scroll?: false;
  body: ReactNode;
}

/** The card they share. Escape closes it too. One that another took the place of keeps what was done in it. */
export function PanelCard({ panels, items }: { panels: OfPage; items: PanelItem[] }) {
  const clear = useSyncExternalStore(onThemeChanged, glassParts).panels;
  const floats = useSyncExternalStore(onThemeChanged, panelsFloat);
  const tabs = panels.tabs.flatMap((id) => items.find((i) => i.id === id) ?? []);
  const label = tabs.find((t) => t.id === panels.front)?.label ?? "Panel";
  return (
    <div className="contents">
      <UnderPanel at="right" clear={clear} sheet={panels.phone} flat={!panels.phone && !floats} label={label} open={!!panels.open} onOpen={panels.slide} width={panels.width} limits={panels.limits} onWidth={panels.setWidth}>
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
          <PanelHead title={label} onClose={panels.close} />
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

export function SwitchRow({ label, on, onChange }: { label: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="flex items-center justify-between gap-3 min-h-9 text-ui leading-ui cursor-pointer">
      {label}
      <input type="checkbox" role="switch" className={switchToggle} checked={on} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

export const sectionName = "m-0 text-ui leading-ui font-normal text-kit-ink-2";

/** One of a few, in a row, with each choice's name; in a narrow panel the names alone. Radios, so the arrow keys move the choice, and it shows at once. */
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

/** What the shell knows of the panels of the pane in front, where that is a page of its own (tab-ids.ts isPagePane): the room the open one takes, and whether it is a sheet. `frame`: the page is an app's own, which has none. */
export interface PanePanels {
  taken: number;
  sheet: boolean;
  frame?: boolean;
}
/** That page says it here as it changes, so the assistant's button in the corner keeps clear of them (layout.tsx). */
export const TellPanePanels = createContext<(now: PanePanels) => void>(() => {});

/**
 * The place beside the shell's own page in front, for a panel of that page's (BesidePage): over the window from Alto's sidebar to
 * the assistant's panel, and what tells the shell (layout.tsx) how much room the panel takes there. Undefined for a page
 * that isn't in front: a tab's picture (live-tab.tsx), or under all tabs.
 */
export const BesidePageContext = createContext<{ place: HTMLElement; tell: (now: PanePanels) => void } | undefined>(undefined);

const BESIDE_WIDTH = 360;
const BESIDE_LIMITS = [280, 560] as const;

/**
 * One panel beside the page, as a start page's are: the page moves over for it, a drag of its edge sizes it, and Close and Escape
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
  const floats = useSyncExternalStore(onThemeChanged, panelsFloat);
  const taken = open && !sheet ? roomOf(width, floats) : 0;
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
    <div className="contents">
      <UnderPanel at="right" clear={clear} sheet={sheet} flat={!sheet && !floats} label={label} open={open} onOpen={(on) => (on ? onOpen() : onClose())} width={width} limits={[BESIDE_LIMITS[0], Math.max(BESIDE_LIMITS[0], Math.min(BESIDE_LIMITS[1], room))]} onWidth={setWidth} className={sheet ? "h-[80%] max-h-[80%]!" : ""}>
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
          <PanelHead title={title} onClose={close} />
          {children}
        </div>
      </UnderPanel>
    </div>,
    place,
  );
}

/** Where Customize has what is of the page in front (more-panel.tsx), for a page that draws that itself (shell/tabs/new-tab-pane.tsx); undefined while Customize isn't open. */
export const CustomizeSlot = createContext<HTMLElement | null>(null);
