import type { Segment } from "@shared/protocol";
import { formatOffset } from "@/lib/format";
import { lineFor, type TimelineBlock } from "@/lib/timeline";

/**
 * The points as Markdown, under their subjects, each with the transcript line it came from quoted verbatim. As the
 * timeline and the share image show them: a done point ticked (`- [x]`), a discarded one struck through.
 */
export function pointsAsMarkdown(blocks: readonly TimelineBlock[], selected: ReadonlySet<string>, transcript: readonly Segment[]) {
  const parts: string[] = [];
  let lastSubjectId: string | undefined;
  for (const block of blocks) {
    const points = block.points.filter((point) => selected.has(point.key));
    if (points.length === 0) continue;
    // A stretch with nothing selected in between does not start the same subject over.
    if (block.subject.id !== lastSubjectId) {
      if (lastSubjectId !== undefined) parts.push("");
      const title = block.parent ? `${block.parent.title} › ${block.subject.title}` : block.subject.title;
      parts.push(`## ${title} (from ${formatOffset(block.at ?? 0)})`);
    }
    lastSubjectId = block.subject.id;
    for (const point of points) {
      const indent = point.sub ? "  " : "";
      const text = point.state === "discarded" ? `~~${point.text}~~ (discarded)` : point.text;
      const tick = point.state === "done" ? "[x] " : "";
      parts.push(`${indent}- ${tick}[${point.at !== undefined ? formatOffset(point.at) : "?"}] ${text}`);
      const line = transcript[lineFor(transcript, point)];
      // Found by time, the line has to reach the point's time: one said live is not a line yet, and an earlier line is not its quote.
      if (line && (line.id === point.segmentId || point.at === undefined || point.at <= line.end + 1)) parts.push(`${indent}  > [${formatOffset(line.start)}] ${line.text}`);
    }
  }
  return parts.join("\n").trim() + "\n";
}
