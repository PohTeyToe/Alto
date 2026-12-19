import { useState } from "react";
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

/**
 * The chat's AI not allowed because the person closed the question (none kept, so Settings lists nothing to turn on):
 * the card asks it again in place. Allowed, it says so, and the message is theirs to send again; refused, it becomes the
 * way to Settings' App permissions, where that answer is kept.
 */
export function AllowAiCard() {
  const [state, setState] = useState<"idle" | "asking" | "allowed" | "refused">("idle");
  // Answered Don't allow this time: that is kept, and Settings turns it on.
  if (state === "refused") return <SettingsCard pane="permissions" />;
  if (state === "allowed")
    return (
      <p className="settings-card" role="status">
        <img src="/icons/settings.svg" alt="" />
        <span className="settings-card-text">
          <span>AI allowed</span>
          <span>Send your message again</span>
        </span>
      </p>
    );
  return (
    <button
      type="button"
      className="settings-card"
      disabled={state === "asking"}
      aria-busy={state === "asking" || undefined}
      onClick={() => {
        setState("asking");
        void import("../lib/dev-assistant")
          .then(async (m) => ((await m.askToAllowAi()) ? "allowed" : (await m.aiRefused()) ? "refused" : "idle"))
          .then(setState, () => setState("idle"));
      }}
    >
      <img src="/icons/settings.svg" alt="" />
      <span className="settings-card-text">
        <span>Allow AI</span>
        <span>The assistant asks before it uses AI</span>
      </span>
      <span className="button">Allow</span>
    </button>
  );
}
