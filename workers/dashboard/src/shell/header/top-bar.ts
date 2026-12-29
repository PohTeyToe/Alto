// The top bar put away (lib/theme.ts topBarHides, picked in Customize): the page then has the whole window, and the bar slides
// in over it while the pointer rests at the window's top (Layout.tsx).
import { useIsMobile } from "../../components/panels";
import { useTitleBar } from "../../lib/alto-desktop";

/** Whether it can be put away here: not on a phone or a touch screen, where no pointer brings it back, nor where it is the window's own title bar, whose buttons would lie over the page. */
export function useTopBarCanHide(): boolean {
  const phone = useIsMobile();
  const titleBar = useTitleBar();
  return !phone && !titleBar && matchMedia("(hover: hover)").matches;
}
