import { openSettings, type SettingsPane } from "../lib/sandbox";

/** What a chat error asks for, by the Settings pane that mends it. */
const ASKS: Partial<Record<SettingsPane, string>> = { ai: "Set up AI", permissions: "Allow AI" };

/** A chat error that Settings mends, as one item in the error's place: Settings' icon, what to do there, and Open. All of it opens Settings at the pane. */
export function SettingsCard({ pane }: { pane: SettingsPane }) {
  return (
    <button type="button" className="settings-card" onClick={() => openSettings(pane)}>
      <img src="/icons/settings.svg" alt="" />
      <span className="settings-card-text">
        <span>{ASKS[pane]}</span>
        <span>Settings</span>
      </span>
      <span className="button">Open</span>
    </button>
  );
}
