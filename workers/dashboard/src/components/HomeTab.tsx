import { NavLink } from "react-router";
import { PRODUCT_NAME } from "../name";
import { AppIcon } from "./AppIcon";
import { Tooltip } from "./Tooltip";

/** Alto's mark and name, first in the header, before the tabs: the link to Home. A phone's has the mark alone. */
export function HomeTab() {
  return (
    <Tooltip
      side="bottom"
      trigger={
        <NavLink to="/" end className="home-tab" draggable={false} aria-label={`${PRODUCT_NAME} Home`}>
          <AppIcon name={PRODUCT_NAME} icon="/icons/icon.svg" appKey="appos" />
          <span className="bar-words">{PRODUCT_NAME}</span>
        </NavLink>
      }
    >
      Home
    </Tooltip>
  );
}
