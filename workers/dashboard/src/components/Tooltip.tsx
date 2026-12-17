// The design system's Tooltip, on UI SDK's: the name of an icon-only control, on hover and on keyboard focus. An ink
// pill in the top layer, 6px from its control, above it unless `side` says otherwise; it flips and shifts to stay on screen.
// Its look and motion are the design system's, in styles.css (.tooltip). A label drawn in CSS alone (the dock's app
// names) joins .tooltip's selectors rather than copy them.
import type { ReactElement, ReactNode } from "react";
import { Tooltip as TooltipRoot, TooltipContent, TooltipShortcut, TooltipTrigger } from "@ui-sdk/react/tooltip";

/** How long the pointer rests on a control before its name opens, in ms; a neighbour's opens at once after one has. */
export const TOOLTIP_DELAY = 400;

export function Tooltip({ trigger, children, shortcut, side = "top" }: {
  /** The control it names: one element. */
  trigger: ReactElement;
  /** The control's name, two words at most. */
  children: ReactNode;
  /** The control's keyboard shortcut as a hint, in UI SDK's form (`mod+b`): shown in the platform's keys, not bound. */
  shortcut?: string;
  side?: "top" | "right" | "bottom" | "left";
}) {
  return (
    <TooltipRoot delay={TOOLTIP_DELAY} shortcut={shortcut}>
      <TooltipTrigger render={trigger} />
      <TooltipContent className="tooltip" side={side} sideOffset={6}>
        <span>{children}</span>
        {shortcut ? <TooltipShortcut className="tooltip-kbd" /> : null}
      </TooltipContent>
    </TooltipRoot>
  );
}
