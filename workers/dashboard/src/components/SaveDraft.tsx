import type { TabFile } from "../lib/file-agents";
import { guestOf, useAccount } from "../lib/cloud";
import { saveTab, useIsDraft } from "../lib/drafts";

/**
 * Save on the tab of a draft (lib/drafts.ts), and on a phone beside the open app's name: it asks where the draft goes and
 * what it is called. Nothing for any other file. In the bar's own greys, quieter than the name: a pill on the tab shown,
 * plain words on the others.
 */
export function SaveDraft({ id, file, name, className = "" }: { id: string; file: TabFile | null; name: string; className?: string }) {
  const guest = !!guestOf(useAccount());
  if (!useIsDraft(id, file)) return null;
  return (
    <button
      type="button"
      className={`save-draft flex-none w-10 h-5 p-0 inline-flex items-center justify-center border-none rounded-full bg-transparent text-muted-foreground hover:bg-hover hover:text-ink [.app-tab.active_&,.tabs-bar_&]:bg-[color-mix(in_srgb,var(--fg)_9%,transparent)] [.app-tab.active_&,.tabs-bar_&]:text-ink-secondary [.app-tab.active_&:hover,.tabs-bar_&:hover]:bg-[color-mix(in_srgb,var(--fg)_15%,transparent)] [.app-tab.active_&:hover,.tabs-bar_&:hover]:text-ink [font-family:inherit] text-caption leading-none font-book [transition:background-color_150ms_ease-out,color_150ms_ease-out] focus-visible:[outline:2px_solid_var(--ring)] ${className}`}
      aria-label={`Save ${name}`}
      title={guest ? "Sign in to keep this draft" : "Save this draft to a folder"}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={() => void saveTab(id)}
    >
      Save
    </button>
  );
}
