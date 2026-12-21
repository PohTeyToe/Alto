import { NavLink } from "react-router";
import { PRODUCT_NAME } from "../name";
import { AltoFace } from "./AltoFace";
import { Tooltip } from "./Tooltip";
import { barWords } from "./HeaderMenus";

export const homeTab = "home-tab h-7 rounded-full [transition:background-color_150ms_cubic-bezier(0.215,0.61,0.355,1)] [--icon:20px] flex-none flex items-center gap-1.5 py-0 pr-2.5 pl-1 text-foreground no-underline outline-none [-webkit-touch-callout:none] select-none focus-visible:[box-shadow:0_0_0_2px_var(--muted)] max-desk:justify-center [&_.icon-tile]:rounded-xs";

/**
 * Alto's mark and name, first in the header, before the tabs: the link to Home. A phone's has the mark alone. The mark
 * is the face drawn in Alto's own ink (AltoFace), so it reads in Alto's dark theme on a device set to light, where the
 * picture file (public/icons/icon.svg) would follow the device.
 */
export function HomeTab() {
  return (
    <Tooltip
      side="bottom"
      trigger={
        <NavLink to="/" end className={`${homeTab} text-ui font-book max-desk:w-7 max-desk:p-0`} draggable={false} aria-label={`${PRODUCT_NAME} Home`}>
          <AltoFace size={20} />
          <span className={barWords}>{PRODUCT_NAME}</span>
        </NavLink>
      }
    >
      Home
    </Tooltip>
  );
}
