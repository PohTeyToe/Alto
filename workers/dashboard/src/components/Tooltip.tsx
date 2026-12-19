// The design system's Tooltip, on UI SDK's: the name of an icon-only control, on hover and on keyboard focus. An ink
// pill in the top layer, 6px from its control (or `offset`), above it unless `side` says otherwise; it flips and shifts to
// stay on screen. Its look and motion are the design system's, in styles.css (.tooltip).
import type { ReactElement, ReactNode } from "react";
import { Tooltip as TooltipRoot, TooltipContent, TooltipShortcut, TooltipTrigger } from "@ui-sdk/react/tooltip";

export function Tooltip({ trigger, children, shortcut, side = "top", offset = 6, delay = 400 }: {
  /** The control it names: one element. */
  trigger: ReactElement;
  /** The control's name, two words at most. */
  children: ReactNode;
  /** The control's keyboard shortcut as a hint, in UI SDK's form (`mod+b`): shown in the platform's keys, not bound. */
  shortcut?: string;
  side?: "top" | "right" | "bottom" | "left";
  /** Its distance from the control, in px. */
  offset?: number;
  /** How long the pointer rests on the control before it shows, in ms. */
  delay?: number;
}) {
  return (
    <TooltipRoot delay={delay} shortcut={shortcut}>
      <TooltipTrigger render={trigger} />
      <TooltipContent className="tooltip" side={side} sideOffset={offset}>
        <span>{children}</span>
        {shortcut ? <TooltipShortcut className="tooltip-kbd" /> : null}
      </TooltipContent>
    </TooltipRoot>
  );
}
