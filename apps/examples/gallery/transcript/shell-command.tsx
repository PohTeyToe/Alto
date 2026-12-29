// Shell command row for transcript.tsx: statement hover/selection, indent guides, and response popover.
import type { Action } from "@assistant-ui/trajectory";
import { BAKEOFF_NAMESPACE, type BakeoffCommand } from "@assistant-ui/trajectory/convert";
import {
  attachBefore,
  piecesOf,
  statementsOf,
  statementState,
  type Role,
} from "@assistant-ui/trajectory/tree";
import * as Popover from "@radix-ui/react-popover";
import { fold } from "cmdfold";
import { useMemo, useRef, useState, type CSSProperties, type MouseEvent } from "react";
import { actionFailed } from "../trajectory.ts";
import { Response, callTitle } from "./response-popover.tsx";
import { useGuides, useStatementBoxes } from "./shell-measure.ts";
import { CommandPiece, marksOf, named, type Piece } from "./shell-piece.tsx";

/** How a call ended: failed (an error result), done (a result came back), or unknown (none in the trace). */
const stateOf = (action: Action) => (actionFailed(action) ? "failed" : action.output || action.end_time ? "done" : "unknown");

/** A folded command as pieces to highlight, on one grid of whole columns (@assistant-ui/trajectory/tree's piecesOf). */
export const pieces = (command: string): Piece[] => named(piecesOf(command));

/** Lucide's "terminal" (ISC), the >_ before a shell command, colored by how the call ended (styles/transcript.css). */
const TerminalIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <polyline points="4 17 10 11 4 5" />
    <line x1="12" x2="20" y1="19" y2="19" />
  </svg>
);

const SKIPPED = "Didn't run: an earlier command failed";

export function Command({ action, cwd }: { action: Action; cwd?: string }) {
  const state = stateOf(action);
  const command = action.canonical!.shell_command!.command;
  const recorded = (action.extensions?.[BAKEOFF_NAMESPACE] as { commands?: BakeoffCommand[] } | undefined)?.commands;
  const { parts, statements, rowRole } = useMemo(() => {
    const folded = fold(command).text;
    const lines = folded.split("\n");
    const rawParts = piecesOf(folded);
    const statements = recorded && statementsOf(lines, rawParts, recorded);
    const parts = named(attachBefore(rawParts, statements));
    // No record of what ran: the statements as the command reads.
    const roles: Role[] = (statements?.length ? statements : statementsOf(lines, rawParts, [])).map((s) => s.role);
    const rowRole: Role = roles.includes("edit") ? "edit" : roles.length > 0 && roles.every((r) => r === "read") ? "read" : "neutral";
    return { parts, statements, rowRole };
  }, [command, recorded]);
  const box = useRef<HTMLSpanElement>(null);
  const guides = useGuides(box, parts);
  const boxes = useStatementBoxes(box, parts, statements);
  const [hover, setHover] = useState<number>();
  const [markHover, setMarkHover] = useState(false);
  /** The statement under the pointer. */
  const under = (e: MouseEvent) => {
    const origin = box.current?.getBoundingClientRect();
    if (!origin) return undefined;
    const x = e.clientX - origin.left;
    const y = e.clientY - origin.top;
    const i = boxes.findIndex((rects) => rects.some((r) => x >= r.left && x <= r.left + r.width && y >= r.top && y <= r.top + r.height));
    return i < 0 ? undefined : i;
  };
  // What's open: the statement a click picked (one that ran), or the whole call (-1: without Bakeoff's record, or from
  // the keyboard). A click on what's open closes it.
  const [opened, setOpened] = useState<number>();
  const row = useRef<HTMLButtonElement>(null);
  const toggle = (e: MouseEvent<HTMLButtonElement>) => {
    const i = !statements || e.detail === 0 ? -1 : (under(e) ?? -2);
    if (i === -2 || (i >= 0 && statements![i]!.ran === "skipped")) return setOpened(undefined);
    setOpened(opened === i ? undefined : i);
  };
  // Where it points: the open statement's first box, or the row. Its context element is the row, so the popover
  // follows it as the transcript scrolls (floating-ui watches the row's scrolling ancestors).
  const anchor = useMemo(
    () => ({
      current: {
        get contextElement() {
          return row.current ?? undefined;
        },
        getBoundingClientRect: () => {
          const r = row.current?.getBoundingClientRect() ?? new DOMRect();
          const origin = box.current?.getBoundingClientRect();
          const first = opened !== undefined && opened >= 0 ? boxes[opened]?.[0] : undefined;
          return origin && first ? new DOMRect(origin.left + first.left, origin.top + first.top, first.width, first.height) : r;
        },
      },
    }),
    [opened, boxes],
  );
  const pickedStmt = opened !== undefined && opened >= 0 ? statements?.[opened] : undefined;
  const picked = pickedStmt?.ran;
  const hovered = hover === undefined ? undefined : statements?.[hover];
  return (
    <Popover.Root open={opened !== undefined} onOpenChange={(open) => !open && setOpened(undefined)}>
      <Popover.Anchor virtualRef={anchor} />
      <button
        ref={row}
        type="button"
        className="shell-row"
        data-statements={statements ? "" : undefined}
        data-role={rowRole}
        data-state={state}
        aria-haspopup="dialog"
        aria-expanded={opened !== undefined}
        aria-label={`${callTitle(action, cwd)}: show the response`}
        title={hovered?.ran === "skipped" ? SKIPPED : hovered?.ran.exit_code === undefined && hovered ? "Exit status not recorded" : undefined}
        // The row is outside the popover, so Radix would close it on this press: the click decides instead.
        onPointerDown={(e) => opened !== undefined && e.stopPropagation()}
        onClick={toggle}
        onMouseMove={(e) => statements && setHover(under(e))}
        onMouseLeave={() => {
          setHover(undefined);
          setMarkHover(false);
        }}
      >
        <span
          className="shell-mark"
          data-state={state}
          title={state === "failed" ? "Failed" : state === "done" ? "Done" : undefined}
          onMouseEnter={() => setMarkHover(true)}
          onMouseLeave={() => setMarkHover(false)}
        >
          <TerminalIcon />
        </span>
        <span
          className="shell-command"
          ref={box}
          data-hover={hover !== undefined || undefined}
          style={(markHover ? { "--st-all": 1 } : hover !== undefined ? { [`--st-${hover}`]: 1 } : undefined) as CSSProperties | undefined}
        >
          {boxes.map((rects, i) => {
            const stmt = statements![i]!;
            return rects.map((r, j) => (
              <span
                key={`${i}-${j}`}
                className="statement"
                data-state={statementState(stmt)}
                data-role={stmt.role}
                data-first={j === 0 || undefined}
                data-hover={markHover || hover === i || undefined}
                style={r}
                aria-hidden="true"
              />
            ));
          })}
          {parts.map((p, i) => (
            <CommandPiece key={i} piece={p} marks={statements && marksOf(p, statements)} />
          ))}
          {guides.map((g, i) => (
            <span key={i} className="indent-guide" data-diff={g.diff} style={{ left: g.left, top: g.top, height: g.height }} aria-hidden="true" />
          ))}
        </span>
      </button>
      {opened !== undefined && (
        <Response
          action={action}
          cwd={cwd}
          command={picked && picked !== "skipped" ? picked : undefined}
          pipedTo={picked && picked !== "skipped" ? pickedStmt?.pipedTo : undefined}
          onClose={() => row.current?.focus()}
        />
      )}
    </Popover.Root>
  );
}
