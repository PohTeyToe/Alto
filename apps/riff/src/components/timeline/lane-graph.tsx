import { Check } from "lucide-react";
import type { PointerEvent } from "react";
import type { LaneRow } from "@/lib/lanes";
import { cn } from "@/lib/utils";

/** Times on the left, the lanes in the middle, subjects and their points on the right; `--graph` is the lanes' width. */
export const ROW = "grid grid-cols-[3.25rem_var(--graph)_1fr] items-start";

/** How far apart the lanes' columns are, in pixels, until there are too many to fit. */
export const LANE = 14;

/** How far apart the lanes are drawn, and which one the mouse is over. */
export type Lanes = { gap: number; hovered: string | null; setHovered: (lane: string | null) => void };

/** While a lane is hovered, the text of rows on other lanes fades back. */
export const fadeUnlessHovered = (hovered: string | null, row: LaneRow) =>
  hovered !== null && hovered !== row.block.subject.id && "[&>:not([aria-hidden])]:opacity-35";

/** The lanes' colors, in the order the lanes open; they come round again after the last. */
const HUES = [
  "oklch(0.62 0.17 255)",
  "oklch(0.66 0.12 185)",
  "oklch(0.62 0.19 300)",
  "oklch(0.72 0.15 65)",
  "oklch(0.64 0.19 20)",
  "oklch(0.66 0.15 145)",
];
/** A lane's color: its own while its subject is open, grey once it is resolved. */
const hue = (n: number, done: boolean) => (done ? "var(--muted-foreground)" : HUES[n % HUES.length]!);
/** A lane's lines are a lighter shade of its dots, lighter still once it is resolved. */
const stroke = (n: number, done: boolean) => `color-mix(in oklch, ${hue(n, done)} ${done ? 35 : 55}%, transparent)`;
const laneX = (column: number, gap: number) => 3 + gap / 2 + column * gap;

/**
 * The row's slice of the lanes: every lane passing through it as a line, the row's own mark on its lane level with its
 * first line of text (a dot, hollow for a sub-bullet, or a check on a resolved subject), and, where the row opens a
 * subject under another, the curve branching off the parent's lane. It reaches over the row's padding (`top` and
 * `bottom`), so the lines of one row meet the next.
 */
export function LaneGraph({ row, top, bottom, lanes }: { row: LaneRow; top: number; bottom: number; lanes: Lanes }) {
  const { gap, hovered, setHovered } = lanes;
  const at = (column: number) => laneX(column, gap);
  const fade = (lane: string) => ({ opacity: hovered !== null && hovered !== lane ? 0.3 : 1 });
  const lane = row.block.subject.id;
  const dotY = top + 10;
  const x = at(row.column);
  const color = hue(row.hue, row.done);
  const line = stroke(row.hue, row.done);
  // The lane under the mouse is the one whose line is nearest it, or the row's own.
  const onPointerMove = (event: PointerEvent) => {
    if (event.pointerType !== "mouse") return;
    const column = Math.round((event.clientX - event.currentTarget.getBoundingClientRect().left - 3 - gap / 2) / gap);
    setHovered(row.lines.find((l) => l.column === column)?.lane ?? lane);
  };
  const live = row.kind === "subject" ? row.block.live : row.point.current;
  const lastOnLane = !row.lines.find((l) => l.column === row.column)?.down;

  return (
    <span
      className="relative self-stretch"
      style={{ marginTop: -top, marginBottom: -bottom }}
      onPointerMove={onPointerMove}
      onPointerLeave={() => setHovered(null)}
      aria-hidden
    >
      {row.lines.map((l) => {
        const style = { ...fade(l.lane), left: at(l.column) - 0.75, background: stroke(l.hue, l.done) };
        return (
          <span key={l.column}>
            {l.up && <span className="absolute top-0 w-[1.5px]" style={{ ...style, height: dotY }} />}
            {l.down && <span className="absolute bottom-0 w-[1.5px]" style={{ ...style, top: dotY }} />}
          </span>
        );
      })}
      <span style={fade(lane)}>
        {row.forkFrom !== undefined && (
          <svg className="absolute top-0 left-0 overflow-visible" width={1} height={dotY}>
            <path
              d={`M ${at(row.forkFrom)} 0 C ${at(row.forkFrom)} ${dotY * 0.6}, ${x} ${dotY * 0.4}, ${x} ${dotY}`}
              fill="none"
              stroke={line}
              strokeWidth={1.5}
            />
          </svg>
        )}
        {row.kind === "subject" && row.done ? (
          <span
            className="absolute flex size-3.5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full text-background"
            style={{ left: x, top: dotY, background: color }}
          >
            <Check className="size-2.5" strokeWidth={3.5} />
          </span>
        ) : (
          <span
            className={cn(
              "absolute -translate-x-1/2 -translate-y-1/2 rounded-full",
              row.kind === "subject" ? "size-2.5" : row.point.sub ? "size-1.5 border bg-background" : "size-1.5",
            )}
            style={{ left: x, top: dotY, ...(row.point?.sub ? { borderColor: color } : { background: color }) }}
          >
            {/* Only the subject being talked about pulses; its latest point just trails the dashed line. */}
            {row.kind === "subject" && live && <span className="absolute inset-0 animate-ping rounded-full opacity-60" style={{ background: color }} />}
          </span>
        )}
        {/* The lane being talked about now trails off below its latest row, where the next point will go. */}
        {live && lastOnLane && (
          <span
            className="absolute h-5 border-l-[1.5px] border-dashed"
            style={{ left: x - 0.75, top: dotY + (row.kind === "subject" ? 5 : 3), borderColor: line }}
          />
        )}
      </span>
    </span>
  );
}
