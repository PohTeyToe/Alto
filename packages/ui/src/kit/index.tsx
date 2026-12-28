// The kit's components: buttons with their tooltips, menus, popovers, fields, switches, the question before something is
// gone, and what a page says while it opens or is offline. They are drawn with kit.css. Opening, placing, the keyboard and
// the roles of popups are UI SDK's. The Kit app (apps/kit) shows each in use.
import { alto, type LiveWorker } from "@alto-os/sdk";
import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { AlertDialog, AlertDialogBackdrop, AlertDialogClose, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from "@ui-sdk/react/alert-dialog";
import { Dialog as DialogRoot, DialogBackdrop, DialogContent, DialogDescription, DialogTitle } from "@ui-sdk/react/dialog";
import { Checkbox as CheckboxRoot } from "@ui-sdk/react/checkbox";
import { Menu as MenuRoot, MenuCheckboxItem, MenuContent, MenuItem, MenuSub, MenuSubContent, MenuSubTrigger, MenuTrigger } from "@ui-sdk/react/menu";
import { Popover, PopoverContent, PopoverTrigger } from "@ui-sdk/react/popover";
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@ui-sdk/react/segmented-control";
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/react/tooltip";
import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type ButtonHTMLAttributes, type CSSProperties, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactElement, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { commitFirst, composing, escapes } from "../keys";
import { useInField, useName } from "./field";
import { Icon, type AnyIcon, type IconName } from "./icons";
import { IconSwap } from "./motion";
import { ScrollFade } from "./scroll-fade";
import { cx } from "./cx";
import { keep } from "./keep";
import type { Connection } from "./toasts";

export { Icon, type AnyIcon, type IconName };
export * from "./motion";
export * from "./notice";
export { ScrollFade } from "./scroll-fade";
export * from "./accordion";
export * from "./agent-dots";
export * from "./ask-bar";
export * from "./autocomplete";
export * from "./avatar";
export * from "./badge";
export { Calendar } from "./calendar";
export * from "./card-fan";
export * from "./carousel";
export * from "./collapsible";
export * from "./color-picker";
export * from "./combobox";
export * from "./command";
export * from "./conversation-search";
export * from "./create-tiles";
export * from "./critter";
export { DateInput } from "./date-input";
export * from "./date-picker";
export * from "./data-table";
export * from "./deck-card";
export * from "./drawer";
export * from "./fold";
export * from "./account";
export * from "./comments";
export * from "./edit-table";
export * from "./emoji-picker";
export * from "./field";
export * from "./file-card";
export * from "./file-input";
export * from "./hover-card";
export * from "./image-cropper";
export * from "./image-generation";
export * from "./list-row";
export * from "./logo-list";
export * from "./outline";
export * from "./picture-card";
export * from "./place-card";
export * from "./rating-pin";
export * from "./scroll-area";
export * from "./scrubber";
export * from "./separator";
export * from "./settings";
export * from "./sidebar";
export * from "./suggestions";
export * from "./tab-bar";
export * from "./tabs";
export * from "./tags";
export * from "./text-field";
export * from "./thread-summary";
export * from "./toggle";
export * from "./trace";
export * from "./usage-meter";
export * from "./voice-bar";
export * from "./waterfall";
export * from "./way-bar";
export * from "./web-preview";
export * from "./prompt-box";
export * from "./tag-field";
export * from "./bubbles";
export * from "./diff-view";
export * from "./pull-request";
export * from "./page-card";
export * from "./stripe-meter";
export * from "./schedule";
export * from "./mail-draft";
export * from "./stat";
export * from "./layers";
export * from "./bar";
export * from "./glass";
export * from "./glass-actions";
export * from "./glass-bar";
export * from "./glass-sheet";
export * from "./quote-card";
export * from "./composer";
export * from "./people";
export * from "./preview-card";
export * from "./preview-list";
export { cx } from "./cx";
export { keep } from "./keep";
export { ToastCard, Toasts, type Connection, type Toast } from "./toasts";

// A server may have no navigator.
export const MAC = /Mac|iP(hone|ad|od)/.test(globalThis.navigator?.platform);
const never = () => () => {};
/** Whether this is a Mac, for what draws a shortcut. A server doesn't know whose page it draws, so there it is no. */
export const useMac = () => useSyncExternalStore(never, () => MAC, () => false);
/** A shortcut as this computer's keyboard names it: keys("mod+shift+z") is ⇧⌘Z on a Mac, Ctrl+Shift+Z elsewhere. */
export const keys = (shortcut: string, mac = MAC): string => keyParts(shortcut, mac).join(mac ? "" : "+");

/** The keys of a shortcut, each as its own words: "⌘" and "K". */
export function keyParts(shortcut: string, mac = MAC): string[] {
  const parts = shortcut.split("+");
  const key = parts.pop()!;
  const names: Record<string, string> = { enter: "↵", delete: "⌫", up: "↑", down: "↓", left: "←", right: "→" };
  const last = names[key] ?? (key.length === 1 ? key.toUpperCase() : key[0]!.toUpperCase() + key.slice(1));
  if (!mac) return [...parts.map((p) => (p === "mod" ? "Ctrl" : p[0]!.toUpperCase() + p.slice(1))), last];
  return [...["alt", "shift", "mod"].flatMap((p) => (parts.includes(p) ? [p === "alt" ? "⌥" : p === "shift" ? "⇧" : "⌘"] : [])), last];
}

type Side = "top" | "right" | "bottom" | "left";

/** A control's name, on hover and on keyboard focus, unless what it opens is open. The control is its one child. */
export function Tip({ label, shortcut, side = "bottom", children }: { label: string; shortcut?: string; side?: Side; children: ReactElement }) {
  const mac = useMac();
  return (
    <Tooltip delay={500} onOpenChange={(open, { event, cancel }) => open && (event?.target as Element | null)?.closest("[aria-expanded='true']") && cancel()}>
      <TooltipTrigger render={children} />
      <TooltipContent className="tip" side={side} sideOffset={8}>
        {label}
        {shortcut && <span className="tip-keys">{keys(shortcut, mac)}</span>}
      </TooltipContent>
    </Tooltip>
  );
}


/** For the `onMouseDown` of a field whose `onFocus` selects what is in it: Safari would put the caret where the press lands instead. */
export function selectAll(e: MouseEvent<HTMLInputElement>) {
  if (e.currentTarget === document.activeElement || matchMedia("(pointer: coarse)").matches) return;
  e.preventDefault();
  e.currentTarget.focus();
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement>;

/**
 * A round icon button. `on`: it is a switch, and whether it is on. `fresh`: something new is behind it, so it is blue with a
 * dot; its label says what. `swap`: its icon changes as it is pressed, and one blurs into the other. A disabled one still takes the keyboard's focus, so its
 * tooltip can say what it is.
 */
export function IconButton({ icon, label, shortcut, on, fresh, swap, side, size, className, disabled, onClick, ...props }: { icon: AnyIcon; label: string; shortcut?: string; on?: boolean; fresh?: boolean; swap?: boolean; side?: Side; size?: number } & ButtonProps) {
  return (
    <Tip label={label} shortcut={shortcut} side={side}>
      <button type="button" className={cx("ib", fresh && "is-on is-fresh", className)} aria-label={label} aria-pressed={on} aria-disabled={disabled || undefined} onMouseDown={keep} onClick={disabled ? undefined : onClick} {...props}>
        {swap ? <IconSwap name={icon} size={size} /> : <Icon name={icon} size={size} />}
      </button>
    </Tip>
  );
}

/**
 * Where the focus goes when a popup closes: back to what had it, so a text being written keeps its caret. With
 * nothing having it, that is the page's `data-refocus`, such as a canvas the arrow keys move on.
 */
export function useBack() {
  const had = useRef<HTMLElement | null>(null);
  return {
    onOpenChange: (open: boolean) => {
      if (!open) return;
      const now = document.activeElement as HTMLElement;
      // A `data-cell` that is written ends as it loses the focus: what it is in has it selected then.
      had.current = now === document.body || now.closest("[data-cell]") ? document.querySelector<HTMLElement>("[data-refocus]") : now;
    },
    refocus: () => had.current,
  };
}

/**
 * A menu and the control that opens it. `trigger` is an element that passes its props to a button; give it a tooltip with
 * `tip`. `refocus`: where the focus goes once it closes, when that isn't where it was (useBack).
 */
export function Menu({ trigger, disabled, tip, side = "bottom", align = "start", offset = 7, shift = 0, width, label, className, refocus, onOpenChange, children }: {
  trigger: ReactElement;
  disabled?: boolean;
  tip?: string;
  side?: Side;
  align?: "start" | "center" | "end";
  offset?: number;
  shift?: number;
  width?: number;
  label?: string;
  className?: string;
  refocus?: () => HTMLElement | null;
  onOpenChange?: (open: boolean) => void;
  children: ReactNode;
}) {
  const back = useBack();
  const to = refocus ?? back.refocus;
  const button = <MenuTrigger render={trigger} disabled={disabled} focusableWhenDisabled onMouseDown={keep} />;
  return (
    <MenuRoot
      onOpenChange={(open, { reason }) => {
        back.onOpenChange(open);
        // A press beside a menu does nothing but close it, and the SDK leaves the focus nowhere then.
        if (reason === "outside-press") to()?.focus({ preventScroll: true });
        onOpenChange?.(open);
      }}
    >
      {tip ? <Tip label={tip}>{button}</Tip> : button}
      <MenuContent className={cx("menu", className)} side={side} align={align} sideOffset={offset} alignOffset={shift} aria-label={label ?? tip} style={width ? { width } : undefined} finalFocus={to}>
        {children}
      </MenuContent>
    </MenuRoot>
  );
}

/** A row of a menu. `checked`: it is one that can be on, and whether it is. `soon`: it is in the design but nothing is behind it yet, and says so. */
export function Item({ icon, media, end, shortcut, checked, danger, soon, disabled, keepOpen, style, onSelect, children }: {
  icon?: AnyIcon;
  media?: ReactNode;
  end?: ReactNode;
  shortcut?: string;
  checked?: boolean;
  danger?: boolean;
  soon?: boolean;
  disabled?: boolean;
  keepOpen?: boolean;
  style?: CSSProperties;
  onSelect?: () => void;
  children: ReactNode;
}) {
  const id = useId();
  const mac = useMac();
  const props = { className: cx("mi", danger && "is-danger"), disabled: disabled || soon, closeOnSelect: !keepOpen, style };
  const row = (
    <>
      {media ?? (icon && <Icon name={icon} size={16} />)}
      <span className="mi-text">{children}</span>
      {soon ? <span className="mi-end">Soon</span> : end !== undefined ? <span className="mi-end">{end}</span> : shortcut ? <span className="mi-end">{keys(shortcut, mac)}</span> : null}
      {checked && (
        <span className="mi-check">
          <Icon name="check" size={16} />
        </span>
      )}
    </>
  );
  if (checked === undefined) return <MenuItem {...props} onSelect={() => onSelect?.()}>{row}</MenuItem>;
  return (
    <MenuCheckboxItem {...props} value={id} checked={checked} onCheckedChange={() => onSelect?.()}>
      {row}
    </MenuCheckboxItem>
  );
}

/** A row that opens another menu beside it. */
export function Sub({ icon, label, width, className, children }: { icon?: AnyIcon; label: string; width?: number; className?: string; children: ReactNode }) {
  return (
    <MenuSub>
      <MenuSubTrigger className="mi">
        {icon && <Icon name={icon} size={16} />}
        <span className="mi-text">{label}</span>
        <span className="mi-end">
          <Icon name="chevron-right" size={16} />
        </span>
      </MenuSubTrigger>
      <MenuSubContent className={cx("menu", className)} sideOffset={11} aria-label={label} style={width ? { width } : undefined}>
        {children}
      </MenuSubContent>
    </MenuSub>
  );
}
export const Line = () => <div className="menu-line" role="separator" />;

/** A panel opened from a control: anything that isn't a list of rows. `children` may be a function of what closes it. `sheet`: from the foot of the page. */
export function Pop({ trigger, disabled, tip, side = "bottom", align = "center", offset = 7, shift = 0, sheet, className, label, onOpenChange, refocus, focus = "content", children }: {
  trigger: ReactElement;
  disabled?: boolean;
  tip?: string;
  side?: Side;
  align?: "start" | "center" | "end";
  offset?: number;
  shift?: number;
  sheet?: boolean;
  className?: string;
  label: string;
  onOpenChange?: (open: boolean) => void;
  refocus?: () => HTMLElement | null;
  focus?: "auto" | "content" | "none" | (() => HTMLElement | null);
  children: ReactNode | ((close: () => void) => ReactNode);
}) {
  const [open, setOpen] = useState(false);
  const back = useBack();
  const to = refocus ?? back.refocus;
  const set = (next: boolean) => {
    back.onOpenChange(next);
    setOpen(next);
    onOpenChange?.(next);
  };
  const button = <PopoverTrigger render={trigger} disabled={disabled} focusableWhenDisabled onMouseDown={keep} />;
  return (
    <Popover
      open={open}
      onOpenChange={(next, { reason }) => {
        set(next);
        // At once: what is pressed may open a popup of its own, which comes back to what has the focus then.
        if (reason === "outside-press") to()?.focus({ preventScroll: true });
      }}
      presentation={sheet ? "sheet" : "popover"}
    >
      {tip ? <Tip label={tip}>{button}</Tip> : button}
      <PopoverContent className={cx("pop", className)} side={side} align={align} sideOffset={offset} alignOffset={shift} aria-label={label} initialFocus={focus} finalFocus={to}>
        {typeof children === "function" ? children(() => set(false)) : children}
      </PopoverContent>
    </Popover>
  );
}

/** One choice of a few, on a grey track: its icons, or its words where it has none. One stop for Tab, where the arrow keys choose. `value` undefined: none is chosen. */
export function Segments<T extends string>({ label, value, options, onChange }: { label: string; value: T | undefined; options: { value: T; label: string; icon?: AnyIcon }[]; onChange: (value: T) => void }) {
  return (
    <SegmentedControl className={cx("seg", options.some((o) => !o.icon) && "is-words")} aria-label={label} value={value ?? null} onValueChange={(to: T | null) => to !== null && onChange(to)}>
      <SegmentedControlIndicator className="seg-thumb" />
      {options.map((o) =>
        o.icon ? (
          <Tip key={o.value} label={o.label}>
            <SegmentedControlItem value={o.value} aria-label={o.label} onMouseDown={keep}>
              <Icon name={o.icon} />
            </SegmentedControlItem>
          </Tip>
        ) : (
          <SegmentedControlItem key={o.value} value={o.value} onMouseDown={keep}>
            {o.label}
          </SegmentedControlItem>
        ),
      )}
    </SegmentedControl>
  );
}

/** One thing that is on or off. In a `Label`, which names it, it needs no `label`. */
export function Switch({ label, on, disabled, onChange }: { label?: string; on: boolean; disabled?: boolean; onChange: (on: boolean) => void }) {
  const named = useInField({ "aria-label": useName(label) || undefined, disabled });
  return <button type="button" className="switch" role="switch" aria-checked={on} {...named} onClick={() => onChange(!on)} />;
}

/** One of several things that can be chosen, or, over them, all of them: `mixed` when only some are. In a `Label` it needs no `label`. A press leaves the focus where it is. */
export function Checkbox({ label, checked, mixed, disabled, tabIndex, onChange }: { label?: string; checked: boolean; mixed?: boolean; disabled?: boolean; tabIndex?: number; onChange: (checked: boolean) => void }) {
  return (
    <CheckboxRoot className="checkbox" aria-label={label} checked={mixed ? "indeterminate" : checked} disabled={disabled} tabIndex={tabIndex} onMouseDown={keep} onCheckedChange={(on) => onChange(on === true)}>
      <svg viewBox="0 0 12 12" width={12} height={12} aria-hidden>
        <path className="checkbox-tick" pathLength={1} d="M2.6 6.3 5 8.6l4.5-5.1" />
        <path className="checkbox-some" pathLength={1} d="M3 6h6" />
      </svg>
    </CheckboxRoot>
  );
}

/**
 * A number in a field, with its unit after it and, with `options`, a menu of the usual ones. What is typed is taken on
 * Enter and when the field is left; up and down arrows step it (by ten with Shift). `value` undefined: there is none, or several.
 */
export function NumberField({ label: own, value, unit, min = 0, max = 10_000, options, before, readOnly, onChange }: {
  label?: string;
  value: number | undefined;
  unit?: string;
  min?: number;
  max?: number;
  options?: { value: number; label: string; end?: string }[];
  before?: ReactNode;
  readOnly?: boolean;
  onChange: (value: number) => void;
}) {
  const label = useName(own);
  const shown = value === undefined ? "" : String(Math.round(value * 100) / 100);
  const [draft, setDraft] = useState<string>();
  const input = useRef<HTMLInputElement>(null);
  const take = (text: string) => {
    // 1,200 is twelve hundred, and 1,5 one and a half. What is around a number may be a unit; text that isn't one changes nothing.
    const n = Number(text.replace(/,(?=\d{3}(?!\d))/g, "").replace(",", ".").replace(/^[^\d.-]+|[^\d.]+$/g, "") || NaN);
    setDraft(undefined);
    if (Number.isFinite(n) && text !== shown) onChange(Math.min(max, Math.max(min, n)));
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (composing(e) || (e.key === "Enter" && commitFirst(e))) return;
    if (e.key === "Enter") {
      take(draft ?? shown);
      input.current?.select();
    } else if (escapes(e)) {
      // Gone before the field is left, which takes what is typed.
      flushSync(() => setDraft(undefined));
      // In a popup the key goes on, and closes that.
      if (input.current?.closest("[popover]")) return;
      input.current?.blur();
    } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      // With no value, or several, there is nothing to step from.
      if (text && !readOnly) onChange(Math.min(max, Math.max(min, (Number(text) || 0) + (e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 10 : 1))));
      setDraft(undefined);
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };
  const text = draft ?? shown;
  const named = useInField({ ref: input, "aria-label": label });
  return (
    <div className="field">
      {before && <span className="field-unit">{before}</span>}
      {/* As wide as its number, so the unit stands right after it. */}
      <input
        {...named}
        inputMode="decimal"
        readOnly={readOnly}
        value={text}
        placeholder="—"
        style={unit && text ? { flex: "none", width: `${text.length + 0.2}ch` } : undefined}
        onChange={(e) => setDraft(e.target.value)}
        onMouseDown={selectAll}
        onFocus={(e) => e.target.select()}
        onBlur={() => draft !== undefined && take(draft)}
        onKeyDown={onKeyDown}
      />
      {unit && text && (
        <span className="field-unit" onMouseDown={(e) => (e.preventDefault(), input.current?.focus())}>
          {unit}
        </span>
      )}
      {unit && <span style={{ flex: 1 }} onMouseDown={(e) => (e.preventDefault(), input.current?.focus())} />}
      {options && (
        <Menu
          label={label}
          align="end"
          offset={2}
          trigger={
            <button type="button" className="field-open" aria-label={`${label} choices`}>
              <Icon name="chevron-down" />
            </button>
          }
        >
          {options.map((o) => (
            <Item key={o.value} end={o.end} checked={o.value === value && o.end === undefined} onSelect={() => onChange(o.value)}>
              {o.label}
            </Item>
          ))}
        </Menu>
      )}
    </div>
  );
}

/** A choice from a menu, in a field. */
export function ChoiceField<T extends string>({ label: own, value, text, icon, options, onChange }: { label?: string; value: T | undefined; text?: ReactNode; icon?: AnyIcon; options: { value: T; label: string; icon?: AnyIcon; media?: ReactNode; style?: CSSProperties }[]; onChange: (value: T) => void }) {
  const label = useName(own);
  const picked = options.find((o) => o.value === value);
  const chosen = picked?.label;
  const named = useInField({ "aria-label": `${label}: ${chosen ?? "mixed"}` });
  return (
    <Menu
      label={label}
      align="end"
      offset={2}
      trigger={
        <button type="button" className="field" {...named}>
          {/* What the choices have beside them, the field has too, unless it has an icon of its own. */}
          {icon ? <Icon name={icon} size={16} /> : picked?.media}
          <span className="field-text">{text ?? chosen ?? "Mixed"}</span>
          <Icon name="chevron-down" />
        </button>
      }
    >
      {options.map((o) => (
        <Item key={o.value} icon={o.icon} media={o.media} checked={o.value === value} style={o.style} onSelect={() => onChange(o.value)}>
          {o.label}
        </Item>
      ))}
    </Menu>
  );
}

/** How wide a panel can be made, and is until somebody does. */
const [NARROWEST, WIDEST, USUAL] = [264, 480, 296];

/**
 * A panel beside what it is about, or a sheet under it on a narrow page (`sheet`, else by the window's width; `top` is where
 * the sheet starts). Escape closes it, and a sheet is dragged down to close too. The page leaves it its room: it floats over
 * what is there. `actions` go before Close. `left`: at the window's left side, where it comes in from, so a page can have one
 * open at each side. `width`: how wide it is beside the page, for one that holds more than a column of fields (296 without); a
 * sheet is as wide as its window. `onWidth`: its inner edge can be dragged, or stepped with the arrow keys, to another width.
 *
 * For what is selected, `cover` is a picture of it, over its name, and `about` a line under that. `of` says which it is, so that
 * another one fades in. The panel is then only as tall as what is in it. `foot`: the one thing to do with it, always in sight.
 * What is in it goes in `SettingsSection`s, a `SettingsRow` for each thing.
 */
export function Panel({ name, about, cover, of, foot, sheet, left, width, onWidth, top = "40%", actions, onClose, children }: { name: string; about?: ReactNode; cover?: ReactNode; of?: string; foot?: ReactNode; sheet?: boolean; left?: boolean; width?: number; onWidth?: (width: number) => void; top?: number | string; actions?: ReactNode; onClose: () => void; children: ReactNode }) {
  const narrow = useNarrow();
  const isSheet = sheet ?? narrow;
  const node = useRef<HTMLElement>(null);
  const from = useRef<number>(undefined);
  const [down, setDown] = useState(0);
  const [held, setHeld] = useState(false);
  useLayoutEffect(() => {
    const self = node.current!;
    const from = document.activeElement as HTMLElement | null;
    // Opened with the keyboard, it has the focus next, and gives it back.
    if (from?.matches("button:focus-visible")) self.focus({ preventScroll: true });
    return () => {
      if (!self.contains(document.activeElement)) return;
      from?.focus({ preventScroll: true });
      // What opened it may be hidden until the page is drawn without it. By then the focus may be somewhere else, and stays.
      queueMicrotask(() => document.activeElement === document.body && from?.focus({ preventScroll: true }));
    };
  }, []);
  function onKeyDown(e: KeyboardEvent) {
    // A popup opened from it has the first Escape, and an input method has its own.
    if (!escapes(e) || (e.target as Element).closest("[popover]")) return;
    e.preventDefault();
    onClose();
  }
  const letGo = () => {
    if (from.current === undefined) return;
    from.current = undefined;
    setHeld(false);
    if (down < 80) return setDown(0);
    setDown(window.innerHeight);
    setTimeout(onClose, 200);
  };
  const drag = isSheet && {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (!e.isPrimary || (e.target as Element).closest("button, a, input")) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      from.current = e.clientY;
      setHeld(true);
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => from.current !== undefined && setDown(Math.max(0, e.clientY - from.current)),
    onPointerUp: letGo,
    onPointerCancel: letGo,
  };
  const wide = width ?? USUAL;
  const size = (to: number) => onWidth!(Math.round(Math.min(WIDEST, Math.max(NARROWEST, to))));
  return (
    <aside
      ref={node}
      className={cx("panel", isSheet ? "is-sheet" : left && "is-left", !!cover && "has-cover", held && "is-held")}
      style={{ "--top": typeof top === "number" ? `${top}px` : top, ...(width && { "--panel-width": `${width}px` }), ...(isSheet && down && { transform: `translateY(${down}px)` }) } as CSSProperties}
      tabIndex={-1}
      aria-label={name}
      onKeyDown={onKeyDown}
    >
      <header className={cx("panel-head", !!cover && "is-cover")} {...drag}>
        {cover && (
          <span key={of} className="panel-cover">
            {cover}
          </span>
        )}
        <div key={`${of} name`} className="panel-title">
          <h2>{name}</h2>
          {about && <p>{about}</p>}
        </div>
        <span className="panel-actions">
          {actions}
          {/* Hugeicons' cross, not the kit's own heavier one: it stands beside the panel's actions, whose icons are theirs. */}
          <IconButton icon={Cancel01Icon} label="Close" onClick={onClose} />
        </span>
      </header>
      <div className={cx("panel-body", !!foot && "has-foot")}>
        <div key={of} className={cx("panel-parts", of !== undefined && "is-of")}>
          {children}
        </div>
      </div>
      {foot && <footer className="panel-foot">{foot}</footer>}
      {onWidth && !isSheet && (
        <div
          className="panel-size"
          role="separator"
          aria-orientation="vertical"
          aria-label={`Width of ${name}`}
          aria-valuenow={wide}
          aria-valuemin={NARROWEST}
          aria-valuemax={WIDEST}
          tabIndex={0}
          onPointerDown={(e) => e.button === 0 && e.currentTarget.setPointerCapture(e.pointerId)}
          onPointerMove={(e) => {
            if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
            const box = node.current!.getBoundingClientRect();
            size(left ? e.clientX - box.left : box.right - e.clientX);
          }}
          onDoubleClick={() => size(USUAL)}
          onKeyDown={(e) => {
            if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
            e.preventDefault();
            size(wide + ((e.key === "ArrowLeft") === !left ? 16 : -16));
          }}
        />
      )}
    </aside>
  );
}

// None on a server, which may render the kit: there no page is narrow, until the browser says.
const NARROW = globalThis.matchMedia?.("(max-width: 720px)");
/** Whether the page is too narrow for a panel beside what is on it. */
export const useNarrow = () =>
  useSyncExternalStore(
    (changed) => (NARROW.addEventListener("change", changed), () => NARROW.removeEventListener("change", changed)),
    () => NARROW.matches,
    () => false,
  );

/**
 * A field whose words are the file's: spread what it answers on an input or a textarea. They are saved as they are typed, or
 * with `typing: false` once it is left. Somebody else's change shows in it unless this person is in the middle of one, and
 * words that couldn't be saved stay. `save` answers whether it worked. `leaving`: the page is going, or hidden and may never
 * come back, so it has to be sent or kept before anything is waited for.
 */
export function useDraft(value: string, save: (text: string, leaving?: boolean) => Promise<boolean>, { typing = true, required = false } = {}) {
  const [draft, setDraft] = useState<{ text: string; dirty: boolean }>();
  // The same, for events between two draws: a page that goes is told so twice, and saves once.
  const held = useRef(draft);
  const put = (next: typeof draft) => setDraft((held.current = next));
  const sent = useRef<string>(undefined);
  const commit = (leaving = false) => {
    const text = held.current?.dirty ? held.current.text.trim() : undefined;
    if (text === undefined || text === sent.current || (required && !text)) return;
    sent.current = text;
    void save(text, leaving).then((kept) => {
      if (sent.current === text) sent.current = undefined;
      if (kept && held.current?.text.trim() === text) put({ ...held.current, dirty: false });
    });
  };
  const latest = useRef(commit);
  latest.current = commit;
  useEffect(() => {
    if (!typing || !draft?.dirty) return;
    const soon = setTimeout(() => latest.current(), 600);
    return () => clearTimeout(soon);
  }, [typing, draft]);
  // Gone with its panel: what is in it is saved first.
  useEffect(() => () => latest.current(), []);
  // So too as the page goes, when no pause and no blur comes any more, or is hidden, as a phone ends such a page without a
  // word; before what sends or keeps the page's changes hears it (capture).
  useEffect(() => {
    const leave = () => latest.current(true);
    const hidden = () => document.visibilityState === "hidden" && leave();
    addEventListener("pagehide", leave, true);
    document.addEventListener("visibilitychange", hidden, true);
    return () => {
      removeEventListener("pagehide", leave, true);
      document.removeEventListener("visibilitychange", hidden, true);
    };
  }, []);
  return {
    value: draft && (draft.dirty || draft.text.trim() === value) ? draft.text : value,
    onChange: (e: { target: { value: string } }) => put({ text: e.target.value, dirty: true }),
    onBlur: () => {
      commit();
      const now = held.current;
      put(now?.dirty && (now.text.trim() || !required) ? now : undefined);
    },
  };
}

/** Finds the kit's dialogs while they are open: Dialog, Confirm and a panel's sheet. Popovers aren't among them, though their role is dialog too. */
export const MODAL = '[aria-modal="true"]';

/**
 * A few things to fill in or look at, over the page. Escape, its Close and a press beside it close it, unless `onOpenChange`
 * doesn't. `foot`: its buttons, the main one last. For a question before something is gone, use `Confirm`.
 */
export function Dialog({ open, onOpenChange, title, about, foot, width = 400, refocus, children }: { open: boolean; onOpenChange: (open: boolean) => void; title: string; about?: ReactNode; foot?: ReactNode; width?: number; refocus?: () => HTMLElement | null; children?: ReactNode }) {
  return (
    <DialogRoot open={open} onOpenChange={(next) => onOpenChange(next)}>
      <DialogBackdrop className="confirm-scrim" />
      <DialogContent className="dialog" style={{ "--width": `${width}px` } as CSSProperties} finalFocus={refocus}>
        <div className="dialog-head">
          <DialogTitle>{title}</DialogTitle>
          {about && <DialogDescription>{about}</DialogDescription>}
        </div>
        {children && <ScrollFade className="dialog-body">{children}</ScrollFade>}
        {foot && <div className="dialog-foot">{foot}</div>}
        {/* Last, so the focus starts on what there is to do. */}
        <IconButton icon="close" label="Close" className="dialog-close" onClick={() => onOpenChange(false)} />
      </DialogContent>
    </DialogRoot>
  );
}

/** The question before something is gone, or, `harmless`, before something else worth a word. `action` names what is done, as its button says it; it closes once that is. */
export function Confirm({ open, onOpenChange, title, action, harmless, refocus, onAction, children }: { open: boolean; onOpenChange: (open: boolean) => void; title: string; action: string; harmless?: boolean; refocus?: () => HTMLElement | null; onAction: () => unknown; children: ReactNode }) {
  return (
    <AlertDialog open={open} onOpenChange={(next) => onOpenChange(next)}>
      <AlertDialogBackdrop className="confirm-scrim" />
      <AlertDialogContent className="confirm" finalFocus={refocus}>
        <AlertDialogTitle>{title}</AlertDialogTitle>
        <AlertDialogDescription>{children}</AlertDialogDescription>
        <div>
          <AlertDialogClose className="outline-btn">Cancel</AlertDialogClose>
          <AlertDialogClose className={harmless ? "solid-btn" : "solid-btn is-danger"} action={async () => void (await onAction())}>
            {action}
          </AlertDialogClose>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Before the file's state comes: that it is on its way, or why it can't come. `what`: the file, as a person calls it ("deck"). */
export function Waiting({ worker, connection, what }: { worker: Pick<LiveWorker, "info">; connection: Connection; what: string }) {
  const stopped = connection.degraded && connection.status === "stopped";
  const [why, setWhy] = useState<string>();
  useEffect(() => {
    if (!stopped) return setWhy(undefined);
    // The stream says only its status: the file's own answer says why (it is deleted, or not shared with them).
    worker.info().then(
      () => alto.reportError("didnt-load", connection.message),
      (e: unknown) => setWhy(e instanceof Error ? e.message : String(e)),
    );
  }, [stopped, worker]);
  if (!connection.degraded)
    return (
      <div className="alone" role="status">
        <span className="spin" />
        <span className="sr-only">Opening the {what}</span>
      </div>
    );
  return (
    <div className="alone" role="alert">
      <p>{stopped ? (why ?? `The ${what} didn't open.`) : `Can't reach this ${what}. Trying again...`}</p>
      <button type="button" className="outline-btn" onClick={() => connection.reconnect()}>
        Try again
      </button>
    </div>
  );
}

