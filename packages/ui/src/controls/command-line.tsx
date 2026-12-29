import { Button } from "./button";
import { cn } from "./cn";
import { useCopy } from "../input/use-copy";

/**
 * A shell line for the person to paste into a terminal (an app's CLI: alto.cliLine), with Copy. The whole line selects
 * on one click, for a frame where the clipboard is refused.
 */
function CommandLine({ line, className }: { line: string; className?: string }) {
  const { said, copy } = useCopy(line);
  return (
    <div data-slot="command-line" className={cn("flex items-start gap-2 rounded-control border bg-foreground/[0.03] p-2", className)}>
      <code className="min-w-0 flex-1 font-mono text-meta break-all select-all">{line}</code>
      <Button type="button" size="sm" variant="ghost" onClick={copy}>
        {said === "Copied" ? "Copied" : said === "Couldn't copy" ? "Couldn't copy. Select the text." : "Copy"}
      </Button>
    </div>
  );
}

export { CommandLine };
