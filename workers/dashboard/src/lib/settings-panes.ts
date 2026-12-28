import type { IconName } from "../components/Icon";
import { PUSH_READY } from "./push";
import { ROLES } from "./roles";
import type { SettingsPane } from "./sandbox";

/** Settings' panes, in the order its dialog names them (components/Settings.tsx). */
export const SETTINGS_PANES: { id: SettingsPane; title: string; icon: IconName; badge?: string }[] = [
  { id: "ai", title: "AI & voice", icon: "ai-magic" },
  { id: "roles", title: "Roles", icon: "briefcase-01" },
  { id: "connections", title: "Connections", icon: "link-01" },
  ...(PUSH_READY ? [{ id: "notifications" as const, title: "Notifications", icon: "notification-03" as const }] : []),
  { id: "permissions", title: "App permissions", icon: "square-lock-02" },
  { id: "accounts", title: "Accounts", icon: "user" },
  { id: "agents", title: "Agents", icon: "robot-01", badge: "Beta" },
];

/**
 * What is in each pane, by the names it shows them under (Settings scrolls to the one picked by that text), and the
 * names Alto's menus give a pane (the avatar menu's Manage accounts).
 */
const HAS: Record<SettingsPane, string[]> = {
  ai: ["Anthropic API key", "Transcription", "ElevenLabs API key"],
  roles: Object.values(ROLES).map((r) => r.title),
  connections: ["GitHub", "Atmosphere", "Servers"],
  notifications: ["This device", "Your devices", "Lost a device?"],
  permissions: [],
  accounts: ["Manage accounts", "Add account", "Storage", "Close account", "Privacy policy", "Terms"],
  agents: [],
};

/** A pane, with the word beside its name (`badge`), or something in one (`within`, the pane's name). */
export type SettingsFind = { key: string; pane: SettingsPane; name: string; icon: IconName; badge?: string; within?: string };

/** Everything Settings' own field finds, and Search's (components/QuickOpen.tsx): each pane, then what is in it. */
export const SETTINGS_FINDS: SettingsFind[] = SETTINGS_PANES.flatMap((p) => [
  { key: p.id, pane: p.id, name: p.title, icon: p.icon, badge: p.badge },
  ...HAS[p.id].map((name) => ({ key: `${p.id}:${name}`, pane: p.id, name, icon: p.icon, within: p.title })),
]);
