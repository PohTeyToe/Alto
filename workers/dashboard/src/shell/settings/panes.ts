import type { IconName } from "../../components/Icon";
import { PUSH_READY } from "../../lib/push";
import { ROLES } from "../../../../../packages/app-bundle/src/app-roles";

/** Settings' panes, and Accounts, which opens as a dialog of its own (account/identity/Accounts.tsx). */
const panes = [
  { id: "ai", title: "AI & voice", icon: "ai-magic", terms: ["Anthropic API key", "Transcription", "ElevenLabs API key"] },
  { id: "roles", title: "Roles", icon: "briefcase-01", terms: Object.values(ROLES).map((r) => r.title) },
  { id: "connections", title: "Connections", icon: "link-01", terms: ["GitHub", "Atmosphere", "Servers"] },
  { id: "notifications", title: "Notifications", icon: "notification-03", terms: ["This device", "Your devices", "Lost a device?"] },
  { id: "permissions", title: "App permissions", icon: "square-lock-02", terms: [] },
  { id: "accounts", title: "Accounts", icon: "user", terms: ["Manage accounts", "Add account", "Sign out", "Storage", "Close account", "Privacy policy", "Terms"] },
] as const;

export type SettingsPane = (typeof panes)[number]["id"];

/** A pane, or something in one (`within`, the pane's name). */
export type SettingsFind = { key: string; pane: SettingsPane; name: string; icon: IconName; within?: string };

/** Everything Settings' own field finds, and Search's (shell/search/results.tsx): each pane, then what is in it. */
export const SETTINGS_FINDS: SettingsFind[] = panes.flatMap((p): SettingsFind[] => {
  if (p.id === "notifications" && !PUSH_READY) return [];
  return [
    { key: p.id, pane: p.id, name: p.title, icon: p.icon },
    ...p.terms.map((name) => ({ key: `${p.id}:${name}`, pane: p.id, name, icon: p.icon, within: p.title })),
  ];
});
