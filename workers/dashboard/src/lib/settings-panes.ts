import type { IconName } from "../components/Icon";
import { PUSH_READY } from "./push";
import type { SettingsPane } from "./sandbox";

/** Settings' panes, in the order its dialog names them (components/Settings.tsx). Search lists these, after Settings itself (components/QuickOpen.tsx). */
export const SETTINGS_PANES: { id: SettingsPane; title: string; icon: IconName }[] = [
  { id: "ai", title: "AI & voice", icon: "ai-magic" },
  { id: "appearance", title: "Appearance", icon: "paint-board" },
  { id: "roles", title: "Roles", icon: "briefcase-01" },
  { id: "connections", title: "Connections", icon: "link-01" },
  ...(PUSH_READY ? [{ id: "notifications" as const, title: "Notifications", icon: "notification-03" as const }] : []),
  { id: "permissions", title: "App permissions", icon: "square-lock-02" },
  { id: "accounts", title: "Accounts", icon: "user" },
];
