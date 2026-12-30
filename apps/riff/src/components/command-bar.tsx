import { ArrowUp, Loader2 } from "lucide-react";
import { type FormEvent, useState } from "react";
import type { AgentRun } from "../../shared/protocol";
import { Button } from "alto-ui";
import { errorText } from "alto-ui/error-text";
import { useIsMobile } from "../hooks/use-mobile";
import { tooLong } from "alto-ui/too-long";

const MAX_COMMAND = 2000;

/**
 * Tells the agent what to do with the map, such as "clean up the whole map" or "merge the two hiring subjects". A
 * reorganize pass carries it out and can rework anything; its progress shows up as a run like any other.
 */
export function CommandBar({
  onCommand,
  onUndo,
  runs,
  disabled,
}: {
  /** Starts the run; throws when it can't (another pass is already reworking the map). */
  onCommand: (instruction: string) => void;
  /** Puts back the map from before the latest rework, while nothing else changed it since. */
  onUndo?: () => void;
  runs: readonly AgentRun[];
  disabled: boolean;
}) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const isMobile = useIsMobile();
  const working = runs.some((run) => run.reason.startsWith("Command:") && run.status === "running");
  const lastCommand = runs.findLast((run) => run.reason.startsWith("Command:"));
  const failed = lastCommand?.status === "error";

  const long = tooLong(text.trim().length, MAX_COMMAND);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const instruction = text.trim();
    if (!instruction || long) return;
    try {
      onCommand(instruction);
      setText("");
      setError(null);
    } catch (e) {
      setError(errorText(e));
    }
  };

  const note = long ?? error ?? (working ? "Working on it…" : failed ? `The last command failed: ${lastCommand.error ?? "unknown error"}` : onUndo && "The agent reworked the map.");
  return (
    <form onSubmit={submit} className="mx-auto w-full max-w-3xl px-4 pb-3">
      <div className="flex items-center gap-1 rounded-full border bg-background/90 py-1 pr-1 pl-4 shadow-xs backdrop-blur focus-within:ring-3 focus-within:ring-ring/50">
        <input
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder={
            disabled
              ? "Commands work once there is a map"
              : // A phone has no room for the example.
                isMobile
                ? "Tell the agent what to change"
                : "Tell the agent what to change, e.g. “clean up the whole map”"
          }
          disabled={disabled}
          aria-invalid={!!long}
          aria-label="Command for the agent"
          className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground md:text-sm"
        />
        <Button type="submit" size="icon-sm" className="rounded-full" disabled={disabled || working || !text.trim() || !!long} aria-label="Send command">
          {working ? <Loader2 className="animate-spin" /> : <ArrowUp />}
        </Button>
      </div>
      {note && (
        <p role={!long && (error || failed) ? "alert" : "status"} className={`mt-1 flex items-center gap-2 px-4 text-xs ${long ? "text-destructive" : "text-muted-foreground"}`}>
          {note}
          {!long && onUndo && (
            <Button type="button" variant="link" size="xs" className="px-0" onClick={onUndo}>
              Undo
            </Button>
          )}
        </p>
      )}
    </form>
  );
}
