import { Check } from "lucide-react";
import type { TimelinePoint } from "@/lib/timeline";
import { cn } from "@/lib/utils";

/** What a point says: checked off when done, struck through when discarded. `className` styles an open point. */
export function PointText({ point, className }: { point: Pick<TimelinePoint, "text" | "state">; className?: string }) {
  return (
    <>
      <span
        className={cn(
          className,
          point.state && "text-muted-foreground",
          point.state === "discarded" && "line-through decoration-muted-foreground/60 opacity-70",
        )}
      >
        {point.text}
        {point.state === "done" && <Check className="-mt-0.5 ml-1 inline size-3.5" strokeWidth={2.5} aria-hidden />}
      </span>
      {point.state && <span className="sr-only"> ({point.state})</span>}
    </>
  );
}
