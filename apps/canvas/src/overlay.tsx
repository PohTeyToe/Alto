// What is over the board for the gesture in hand and for what is picked: a navy frame with its handles, a line's two
// ends, the band a mouse draws, the guides an item lines up with. It is drawn in the window's own pixels, over the
// world, so a handle is as large on the screen whatever the zoom. A handle says what it is in `data-handle`, and the
// board (board.tsx) takes the press.
import { RotateClockwiseIcon } from "@hugeicons/core-free-icons";
import { Icon } from "alto-ui/kit";
import type { CSSProperties } from "react";
import type { Item } from "../backend/src/board";
import type { View } from "./board";
import { boundsOf, endsOf, union, type Box, type ById, type Guide } from "./geometry";

const CORNERS = ["nw", "ne", "se", "sw"];
const SIDES = ["n", "e", "s", "w"];

/** `quiet`: a gesture is in hand, and the handles are out of its way. `canEdit`: there are handles at all. */
export function Overlay({ view, picked, byId, canEdit, band, guides, joining, quiet }: { view: View; picked: readonly Item[]; byId: ById; canEdit: boolean; band?: Box; guides: Guide[]; joining?: Item; quiet: boolean }) {
  const at = (b: Box, rot = 0): CSSProperties => ({ left: b.x * view.k + view.x, top: b.y * view.k + view.y, width: b.w * view.k, height: b.h * view.k, rotate: rot ? `${rot}deg` : undefined });
  const [one] = picked;
  const single = picked.length === 1 ? one : undefined;
  const locked = picked.length > 0 && picked.every((i) => i.lock);
  const handles = canEdit && !quiet && !locked;
  const ends = single?.kind === "line" ? endsOf(single, byId) : undefined;
  return (
    <div className="cv-over">
      {guides.map((g, i) => (
        <span key={i} className="cv-guide" style={g.x !== undefined ? { left: g.x * view.k + view.x, top: g.from * view.k + view.y, width: 1, height: (g.to - g.from) * view.k } : { left: g.from * view.k + view.x, top: g.y! * view.k + view.y, width: (g.to - g.from) * view.k, height: 1 }} />
      ))}
      {joining && <span className="cv-sel is-join" style={at(joining, joining.rot)} />}
      {band && <span className="cv-band" style={at(band)} />}
      {/* Each of several, lightly, and one frame around them all. */}
      {picked.length > 1 && picked.map((item) => <span key={item.id} className="cv-sel is-part" style={item.kind === "line" ? at(boundsOf(item, byId)) : at(item, item.rot)} />)}
      {ends
        ? handles && (["a", "b"] as const).map((end) => <span key={end} className="cv-handle" data-handle={end} style={{ left: ends[end].x * view.k + view.x, top: ends[end].y * view.k + view.y }} />)
        : !!one && (
            <span className={locked ? "cv-sel is-locked" : "cv-sel"} style={single ? at(single, single.rot) : at(union(picked.map((i) => boundsOf(i, byId))))}>
              {handles && (
                <>
                  {/* A side can be dragged too, and shows nothing. Text is as tall as its words: only its width is in hand. */}
                  {(single ? (single.kind === "text" ? ["e", "w"] : [...SIDES, ...CORNERS]) : CORNERS).map((h) => (
                    <span key={h} className={h.length === 1 && single?.kind !== "text" ? "cv-handle cv-side" : "cv-handle"} data-handle={h} />
                  ))}
                  <span className="cv-handle cv-rotate" data-handle="rotate">
                    <Icon name={RotateClockwiseIcon} size={12} />
                  </span>
                </>
              )}
            </span>
          )}
    </div>
  );
}
