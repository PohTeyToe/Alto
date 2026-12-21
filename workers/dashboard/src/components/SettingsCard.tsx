import { useState } from "react";
import { openSettings, type SettingsPane } from "../lib/sandbox";
import { chatError } from "../pages/DevAsk";

const settingsCardText = "settings-card-text flex-1 min-w-0 flex flex-col text-ui leading-ui [&>:first-child]:font-book [&>:last-child]:opacity-80";

const settingsCard = "settings-card flex items-center gap-3 w-full max-w-105 h-auto flex-none py-2.5 pr-3 pl-2.5 border-0 rounded-lg bg-danger-soft text-danger [font-family:inherit] text-[length:inherit] [font-weight:inherit] [font-style:inherit] leading-[inherit] text-left cursor-pointer [*+&]:mt-2.5 [&>img]:flex-none [&>img]:w-9 [&>img]:h-9 [&>.button]:bg-danger-soft [&>.button]:text-inherit [&:hover>.button]:bg-[color-mix(in_srgb,var(--danger-solid)_16%,transparent)] [&:hover>.button]:shadow-none";

const buttonLook = "button inline-flex items-center justify-center gap-1.5 h-auto py-1.5 px-4 border-0 rounded-full text-ui leading-ui font-book bg-solid text-background flex-none min-h-8 whitespace-nowrap [transition:background-color_150ms_ease-in-out] [&:is(:hover,_[aria-expanded='true']):not(:disabled)]:bg-foreground focus-visible:[outline:2px_solid_var(--fg)] focus-visible:outline-offset-2 motion-reduce:[transition:none]!";

/** What a chat error asks for, by the Settings pane that mends it. */
const ASKS: Partial<Record<SettingsPane, string>> = { ai: "Set up AI", permissions: "Allow AI" };

/** A chat error that Settings mends, as one item in the error's place: Settings' icon, what to do there, and Open. All of it opens Settings at the pane. */
export function SettingsCard({ pane }: { pane: SettingsPane }) {
  return (
    // A chat error that Settings mends, as one item: its icon, two lines, and Open.
    <button type="button" className={settingsCard} onClick={() => openSettings(pane)}>
      <img src="/icons/settings.svg" alt="" />
      <span className={settingsCardText}>
        <span>{ASKS[pane]}</span>
        <span>Settings</span>
      </span>
      <span className={buttonLook}>Open</span>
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
  /** Why the last press asked nothing, in words (the account out of reach, say). */
  const [note, setNote] = useState<string>();
  // Answered Don't allow this time: that is kept, and Settings turns it on.
  if (state === "refused") return <SettingsCard pane="permissions" />;
  if (state === "allowed")
    return (
      <p className={settingsCard} role="status">
        <img src="/icons/settings.svg" alt="" />
        <span className={settingsCardText}>
          <span>AI allowed</span>
          <span>Send your message again</span>
        </span>
      </p>
    );
  return (
    <>
    <button
      type="button"
      className={settingsCard}
      disabled={state === "asking"}
      aria-busy={state === "asking" || undefined}
      onClick={() => {
        setState("asking");
        setNote(undefined);
        void import("../lib/dev-assistant")
          .then(async (m) => {
            const { allowed, why } = await m.askToAllowAi();
            if (allowed) return setState("allowed");
            if (why === "denied") return setState("refused");
            setState("idle");
            // Closed again: the card waits. Any no without a question says why, never nothing.
            if (why === "account-unreadable") setNote(m.ACCOUNT_UNREADABLE);
            else if (why !== "closed") setNote("Alto couldn't ask now. Try again in a moment.");
          })
          .catch(() => {
            setState("idle");
            setNote("Alto couldn't ask now. Try again in a moment.");
          });
      }}
    >
      <img src="/icons/settings.svg" alt="" />
      <span className={settingsCardText}>
        <span>Allow AI</span>
        <span>The assistant asks before it uses AI</span>
      </span>
      <span className={buttonLook}>Allow</span>
    </button>
    {note && (
      <p className={chatError} role="alert">
        {note}
      </p>
    )}
    </>
  );
}
