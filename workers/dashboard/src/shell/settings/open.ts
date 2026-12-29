import type { SettingsPane } from "./panes";

export const OPEN_SETTINGS = "alto:open-settings";
/** Opens Settings, a dialog over the page that is open, at a pane, and with a setting in it in view (by its name among Settings' panes). */
export const openSettings = (pane: SettingsPane = "ai", setting?: string) => void window.dispatchEvent(new CustomEvent(OPEN_SETTINGS, { detail: { pane, setting } }));
/** Opens Settings, as its row in Alto's menu says. */
export const SETTINGS_KEY = "mod+,";
