import { useEffect, useId, useRef, type ComponentPropsWithoutRef, type ReactNode } from "react";

type PopoverProps = Omit<ComponentPropsWithoutRef<"button">, "content"> & {
  content: ReactNode;
  /** The panel's own class, beside "popover". */
  panelClassName?: string;
  /** Told as the panel shows and hides. */
  onOpenChange?: (open: boolean) => void;
};

/** An informative popover on a button. Hover or keyboard focus previews it. Pressing the
 * button also shows it on touch screens, without taking over the button's own action. */
export function Popover({ content, panelClassName, onOpenChange, children, onClick, ...button }: PopoverProps) {
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const timer = useRef<number>(undefined);
  const stay = () => clearTimeout(timer.current);
  const leave = () => {
    stay();
    timer.current = window.setTimeout(() => panel.current?.hidePopover(), 150);
  };
  const show = () => {
    stay();
    if (panel.current && trigger.current) panel.current.showPopover({ source: trigger.current });
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  return (
    <>
      <button
        type="button"
        {...button}
        ref={trigger}
        aria-describedby={id}
        popoverTarget={id}
        popoverTargetAction="show"
        onClick={(e) => {
          // Show before the action can disable its button, including on a tap with no hover.
          show();
          onClick?.(e);
        }}
        onPointerEnter={(e) => {
          if (e.pointerType === "mouse") show();
        }}
        onPointerLeave={(e) => {
          if (e.pointerType === "mouse") leave();
        }}
        onFocus={(e) => {
          if (e.currentTarget.matches(":focus-visible")) show();
        }}
        onBlur={(e) => {
          if (e.relatedTarget) leave();
        }}
      >
        {children}
      </button>
      {/* The button is the implicit anchor, even inside a scrolling dialog. */}
      <div
        id={id}
        ref={panel}
        className={panelClassName ? `popover fixed inset-auto [position-area:top_span-left] [position-try-fallbacks:flip-block,flip-inline] mt-0 mx-0 mb-2 w-max max-w-[min(300px,calc(100vw_-_32px))] max-h-[40dvh] overflow-auto wrap-anywhere p-3 border-0 rounded-lg bg-popover shadow-menu text-foreground [font-family:inherit] [font-weight:inherit] [font-style:inherit] text-ui leading-ui [&_p]:mt-0.5 [&_p]:mx-0 [&_p]:mb-0 [&_p]:text-muted-foreground [&_strong]:font-book ${panelClassName}` : "popover fixed inset-auto [position-area:top_span-left] [position-try-fallbacks:flip-block,flip-inline] mt-0 mx-0 mb-2 w-max max-w-[min(300px,calc(100vw_-_32px))] max-h-[40dvh] overflow-auto wrap-anywhere p-3 border-0 rounded-lg bg-popover shadow-menu text-foreground [font-family:inherit] [font-weight:inherit] [font-style:inherit] text-ui leading-ui [&_p]:mt-0.5 [&_p]:mx-0 [&_p]:mb-0 [&_p]:text-muted-foreground [&_strong]:font-book"}
        role="tooltip"
        popover="auto"
        onPointerEnter={stay}
        onPointerLeave={leave}
        onToggle={(e) => onOpenChange?.(e.newState === "open")}
      >
        {content}
      </div>
    </>
  );
}
