import type { TabFile } from "../lib/file-agents";
import { saveTab, useIsDraft } from "../lib/drafts";

/**
 * Save on the tab of a draft (lib/drafts.ts), and on a phone beside the open app's name: it asks where the draft goes and
 * what it is called. Nothing for any other file.
 */
export function SaveDraft({ id, file, name, className = "" }: { id: string; file: TabFile | null; name: string; className?: string }) {
  if (!useIsDraft(file)) return null;
  return (
    <button
      type="button"
      className={`save-draft flex-none w-10.5 h-5 p-0 inline-flex items-center justify-center border-none rounded-full bg-accent-soft text-accent-ink [font-family:inherit] text-caption leading-none font-book hover:brightness-95 focus-visible:[outline:2px_solid_var(--ring)] ${className}`}
      aria-label={`Save ${name}`}
      title="Save this draft to a folder"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={() => void saveTab(id)}
    >
      Save
    </button>
  );
}
