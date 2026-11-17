import type { MouseEvent, PointerEvent } from "react";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import { formatOffset } from "@/lib/format";
import type { LaneRow } from "@/lib/lanes";
import { cn } from "@/lib/utils";
import { fadeUnlessHovered, LaneGraph, type Lanes, ROW } from "./lane-graph";
import { PointText } from "./point-text";
import { ARRIVING } from "./use-arrivals";

/**
 * One point on its lane: its time to the left on hover, its mark on the lane, and what was said. A sub-bullet is indented under
 * the point before it, a done point is checked off, a discarded one struck through, and hovering a reworded point shows how it read
 * before.
 */
export function PointRow({
  row,
  lanes,
  arriving,
  selected,
  joinedAbove,
  joinedBelow,
  index,
  onPointerDown,
  onClick,
}: {
  row: LaneRow & { kind: "point" };
  lanes: Lanes;
  /** Just added to the timeline, so it eases in. */
  arriving: boolean;
  selected: boolean;
  /** The rows right above and below are selected points too, so their highlights join into one box. */
  joinedAbove: boolean;
  joinedBelow: boolean;
  /** Its place among all the points, so a drag can find the point nearest the pointer. */
  index: number;
  onPointerDown: (event: PointerEvent) => void;
  onClick: (event: MouseEvent) => void;
}) {
  const { point } = row;
  const { hovered } = lanes;
  const button = (
    <button
      type="button"
      data-point-index={index}
      onPointerDown={onPointerDown}
      onClick={onClick}
      // Holding a point selects it, so it shouldn't also open the browser's menu.
      onContextMenu={(event) => event.nativeEvent instanceof PointerEvent && event.nativeEvent.pointerType !== "mouse" && event.preventDefault()}
      className={cn(
        ROW,
        "group w-full rounded-md py-1 text-left transition-colors",
        fadeUnlessHovered(hovered, row),
        selected ? "bg-primary/10" : "hover:bg-muted/60",
        selected && joinedAbove && "rounded-t-none",
        selected && joinedBelow && "rounded-b-none",
      )}
    >
      {/* Subjects carry the times; a point shows its own on hover, or while selected. */}
      <span
        className={cn(
          "pr-3 text-right text-xs leading-5 text-muted-foreground/80 tabular-nums opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100",
          selected && "opacity-100",
        )}
      >
        {point.at !== undefined ? formatOffset(point.at) : ""}
      </span>
      <LaneGraph row={row} top={4} bottom={4} lanes={lanes} />
      <span className={cn("min-w-0 pr-2 pl-2 text-sm leading-5", point.sub && "pl-6")}>
        <PointText point={point} className={cn("text-foreground/85", point.current && "text-foreground")} />
      </span>
    </button>
  );
  return (
    <li aria-current={point.current ? "true" : undefined} aria-selected={selected} className={cn(arriving && ARRIVING)}>
      {point.history ? (
        <HoverCard openDelay={400} closeDelay={100}>
          <HoverCardTrigger asChild>{button}</HoverCardTrigger>
          <HoverCardContent side="right" align="start" sideOffset={8} collisionPadding={12} className="w-72 p-3">
            <p className="mb-1.5 text-xs font-medium text-muted-foreground">Earlier versions</p>
            <ol className="space-y-1">
              {[...point.history].reverse().map((text, i) => (
                <li key={i} className="text-sm leading-snug text-muted-foreground">
                  {text}
                </li>
              ))}
            </ol>
          </HoverCardContent>
        </HoverCard>
      ) : (
        button
      )}
    </li>
  );
}
