// The design system's GooeyPlus, as the shell draws it: a plus that splits into its actions like droplets, joined by a
// liquid neck while they are close: two to four of them, in a row, each with its name in a tooltip. A pick, a press
// elsewhere or Escape puts them away. Its look and motion are the design system's, in styles.css (.goo). The header's
// Help (components/Help.tsx) is one with its own glyph, whose actions drop down under it.
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Icon, IconSwap, type IconName } from "./Icon";
import { Tooltip } from "./Tooltip";

export interface GooeyAction {
  icon: IconName;
  label: string;
  /** Given the plus, for a menu to open from: the action's own droplet is on its way back by then. */
  onClick: (plus: HTMLButtonElement) => void;
}

export function GooeyPlus({ actions, label, icon, onOpen, toward = "left", className = "" }: {
  /** Nearest the plus first. */
  actions: GooeyAction[];
  /** A glyph in the plus's place. Open, it gives way to a cross, where the plus turns into one. */
  icon?: IconName;
  /** Which way the actions run from the plus: left for one at the page's right, right for one at its left, down for one in the header. */
  toward?: "left" | "right" | "down";
  /** The plus's accessible name. */
  label: string;
  /** The actions are on their way out: a menu one of them opened from the plus closes. */
  onOpen?: () => void;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const plus = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      plus.current?.focus();
    };
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("keydown", key);
    };
  }, [open]);

  const nth = (i: number) => ({ "--i": i + 1 }) as CSSProperties;
  // Names on the actions' side, where the page's edge is on the other; beside a column of them, toward the page.
  const side = toward === "down" ? "left" : toward;
  return (
    <div ref={root} className={`goo ${className}`.trim()} data-open={open ? "" : undefined} data-toward={toward} style={{ "--n": actions.length } as CSSProperties}>
      <svg className="goo-defs" width={0} height={0} aria-hidden focusable="false">
        <defs>
          {/* Blurred, then cut off where it is mostly there: two droplets near each other run together. */}
          <filter id="goo-filter" x="-20%" y="-50%" width="140%" height="200%">
            <feGaussianBlur in="SourceGraphic" stdDeviation={4} result="blur" />
            <feColorMatrix in="blur" mode="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 18 -8" result="goo" />
            <feComposite in="SourceGraphic" in2="goo" operator="atop" />
          </filter>
        </defs>
      </svg>
      <div className="goo-blobs" aria-hidden>
        {actions.map((a, i) => (
          <span key={a.label} className="goo-blob" style={nth(i)} />
        ))}
        <span className="goo-blob goo-blob-main" />
      </div>
      <Tooltip
        side={side}
        trigger={
          <button ref={plus} type="button" className="goo-toggle" aria-expanded={open} aria-label={label} onClick={() => (open || onOpen?.(), setOpen(!open))}>
            {icon ? <IconSwap name={open ? "cancel-01" : icon} size={18} /> : <Icon name="add-01" size={18} />}
          </button>
        }
      >
        {label}
      </Tooltip>
      {actions.map((a, i) => (
        <Tooltip
          key={a.label}
          side={toward === "down" ? side : undefined}
          trigger={
            <button
              type="button"
              className="goo-action"
              style={nth(i)}
              aria-label={a.label}
              tabIndex={open ? 0 : -1}
              onClick={() => {
                setOpen(false);
                a.onClick(plus.current!);
              }}
            >
              <Icon name={a.icon} />
            </button>
          }
        >
          {a.label}
        </Tooltip>
      ))}
    </div>
  );
}
