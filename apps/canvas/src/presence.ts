// What the others see of this page: a new selection goes at once, the cursor and what is in hand about 30 times a
// second, and less often the more people hear it or the more items move.
import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";
import { MAX_PRESENT, type Item, type LiveBox, type Patch, type Presence } from "../shared/board";
import { R, type ById, type Pt } from "../shared/geometry";
import { sendEvery } from "./glide";
import { useEvent } from "./use-event";

type OwnPresence = Omit<Presence, "tab">;

export function useBoardPresence({
  peersCount,
  onPresence,
  sel,
  preview,
  draft,
  real,
  toBoard,
}: {
  peersCount: number;
  onPresence?: (now: OwnPresence) => void;
  sel: readonly string[];
  preview: ReadonlyMap<string, Patch> | undefined;
  draft: Item | undefined;
  real: ById;
  toBoard: (clientX: number, clientY: number) => Pt;
}) {
  const presence = useRef<OwnPresence>({ selection: [] });
  const presenceTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const presenceLast = useRef(0);
  const flushPresence = useEvent(() => {
    clearTimeout(presenceTimer.current);
    presenceTimer.current = undefined;
    presenceLast.current = performance.now();
    onPresence?.(presence.current);
  });
  const pushPresence = useEvent((patch: Partial<OwnPresence>, immediate = false) => {
    if (!onPresence) return;
    const { cursor, selection, live, drawing } = { ...presence.current, ...patch };
    presence.current = { selection: selection!, ...(cursor && { cursor }), ...(live && { live }), ...(drawing && { drawing }) };
    const every = sendEvery(peersCount, Object.keys(live ?? {}).length);
    const wait = presenceLast.current + every - performance.now();
    if (immediate || wait <= 0) flushPresence();
    else presenceTimer.current ??= setTimeout(flushPresence, wait);
  });
  useEffect(() => () => clearTimeout(presenceTimer.current), []);
  useEffect(() => pushPresence({ selection: sel.slice(0, MAX_PRESENT) }, true), [sel, !onPresence, pushPresence]);
  useEffect(() => {
    if (!preview?.size) {
      if (presence.current.live) pushPresence({ live: undefined }, true);
      return;
    }
    const live: Record<string, LiveBox> = {};
    for (const [id, patch] of [...preview].slice(0, MAX_PRESENT)) {
      const { x, y, w, h, rot, size, from, to } = { ...real.get(id), ...patch } as Partial<LiveBox>;
      if (x === undefined || y === undefined) continue;
      live[id] = { x, y, ...(patch.w !== undefined && { w }), ...(patch.h !== undefined && { h }), ...(patch.rot !== undefined && { rot }), ...(patch.size !== undefined && { size }), ...(patch.from !== undefined && { from }), ...(patch.to !== undefined && { to }) };
    }
    pushPresence({ live });
  }, [preview, real, pushPresence]);
  // What is being drawn, the pen's strokes aside: those come once they are done.
  useEffect(() => {
    if (draft ? draft.kind !== "pen" : presence.current.drawing) pushPresence({ drawing: draft }, !draft);
  }, [draft, pushPresence]);

  const onCursorMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!onPresence || e.pointerType === "touch") return;
    const p = toBoard(e.clientX, e.clientY);
    pushPresence({ cursor: { x: R(p.x), y: R(p.y) } });
  };
  const onCursorLeave = () => pushPresence({ cursor: undefined }, true);

  return { onCursorMove, onCursorLeave };
}
