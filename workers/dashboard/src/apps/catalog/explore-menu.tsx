// The menu of an app of the person's in Explore's list, under its row's button: what an app's menu has anywhere
// (app-acts.tsx), whether it is on Home, and Remove, which asks first. Its App info is the panel beside the page.
import { useEffect, useState } from "react";
import { appOnHome, isOnHome } from "../../files/library";
import type { AppSummary } from "../records/model";
import { removeAppsConfirm } from "../../files/livefile/remove";
import { appPin } from "../../lib/pinned";
import { TUCKED, slotKeys } from "../../lib/public-apps";
import { removeSaid } from "../../lib/remove-app";
import { failed } from "../../lib/say";
import { useOpenApp } from "../../files/opening/use-open-app";
import { useAppActs } from "./app-acts";
import { ConfirmDialog } from "../../components/home-sheets";
import { Menu, MenuItem, MenuSeparator } from "../../components/menu";

/** `app`: whose menu is up, under `anchor`: none, and only a question it asked still is. */
export function ExploreMenu({ app, anchor, onClose, showInfo }: { app?: AppSummary; anchor?: HTMLElement; onClose: () => void; showInfo: () => void }) {
  const { launch } = useOpenApp(failed);
  const acts = useAppActs([], { openApp: ({ id }) => void launch(id), showInfo, fail: failed });
  const pin = app && appPin(app.id);
  /** Whether its icon is on Home, read as its menu opens. Files has none there (public-apps.ts TUCKED). */
  const [home, setHome] = useState<{ pin: string; on: boolean }>();
  const tucked = !!app && TUCKED.has(slotKeys([app]).get(app.id) ?? "");
  useEffect(() => {
    if (pin && !tucked) void isOnHome(pin).then((on) => setHome({ pin, on }), () => {});
  }, [pin, tucked]);
  const [ask, setAsk] = useState<{ title: string; text: string; action: string; run: () => void }>();
  const remove = async (app: AppSummary) => {
    const { local, ...words } = await removeAppsConfirm([app]);
    setAsk({ ...words, run: () => void removeSaid([{ id: app.id, local: local[0]!, install: app.install }]) });
  };
  return (
    <>
      {app && pin && (
        <Menu label={app.name} anchor={anchor} align="end" onClose={onClose}>
          {acts.items(app)}
          <MenuSeparator />
          {home?.pin === pin && !tucked && (
            <MenuItem icon={home.on ? "view-off" : "home-01"} onClick={() => void appOnHome(pin, !home.on).catch(failed)}>
              {home.on ? "Hide from Home" : "Show on Home"}
            </MenuItem>
          )}
          <MenuItem icon="delete-02" danger onClick={() => void remove(app).catch(failed)}>
            Remove
          </MenuItem>
        </Menu>
      )}
      {ask && <ConfirmDialog title={ask.title} text={ask.text} action={ask.action} onClose={() => setAsk(undefined)} onConfirm={() => (setAsk(undefined), ask.run())} />}
    </>
  );
}
