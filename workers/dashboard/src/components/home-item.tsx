import { useEffect, useState, type ReactNode } from "react";
import { onAppsChanged } from "../apps/records/store";
import type { AppSummary } from "../apps/records/model";
import { appOnHome } from "../shell/home/actions";
import { getHomeLayout } from "../shell/home/layout";
import { TUCKED, slotKeys } from "../lib/public-apps";
import { failed, say } from "../lib/say";
import { shownName } from "../lib/shown-name";
import { MenuItem } from "./menu";

/**
 * Hide from Home or Show on Home, for an app's menu: only its icon goes or comes, and the app stays the person's. None for an app
 * only opened, or one Home never has an icon for. Asked for where the menu is opened from, so the row is there as it opens.
 */
export function useHomeItem(): (app: AppSummary) => ReactNode {
  const [hidden, setHidden] = useState<readonly string[]>();
  useEffect(() => {
    let stale = false;
    const read = () => void getHomeLayout().then((home) => !stale && setHidden(home.hidden ?? []), () => {});
    read();
    const off = onAppsChanged(read);
    return () => {
      stale = true;
      off();
    };
  }, []);
  return (app) => {
    const slot = slotKeys([app]).get(app.id);
    if (!hidden || app.brought || (slot && TUCKED.has(slot))) return null;
    const on = !hidden.some((key) => key === app.id || key === slot);
    const name = shownName(app.name, app.bundleId);
    return (
      <MenuItem icon={on ? "view-off" : "home-01"} onClick={() => void appOnHome(app.id, !on).then(() => say(on ? `${name} is hidden from Home` : `${name} is on your Home`), failed)}>
        {on ? "Hide from Home" : "Show on Home"}
      </MenuItem>
    );
  };
}
