// What is over the board for the gesture in hand, for what is picked, and for other peers' live selections and cursors:
// a navy frame with its handles, a line's two ends, the band a mouse draws, the guides an item lines up with, and
// colored peer frames + pointer tags. Drawn in the window's own pixels, over the world, so handles and tags stay crisp
// at every zoom.
import { RotateClockwiseIcon } from "@hugeicons/core-free-icons";
import { Icon } from "alto-ui/kit";
import type { CSSProperties } from "react";
import type { Color, Item, Peer } from "../backend/src/board";
import type { View } from "./board";
import { boundsOf, endsOf, union, type Box, type ById, type Guide, type Pt } from "./geometry";
import { paint } from "./pickers";

const CORNERS = ["nw", "ne", "se", "sw"];
const SIDES = ["n", "e", "s", "w"];

export type OverlayProps = {
  view: View;
  picked: readonly Item[];
  byId: ById;
  canEdit: boolean;
  band?: Box;
  guides: Guide[];
  joining?: Item;
  quiet: boolean;
  /** Other connected tabs/people (excluding this tab): their colored selection outlines and live cursors. */
  peers?: readonly Peer[];
  /** Where the agent that draws a board is (draw.ts). */
  agent?: Pt;
};

/** `quiet`: a gesture is in hand, and the handles are out of its way. `canEdit`: there are handles at all. */
export function Overlay({
  view,
  picked,
  byId,
  canEdit,
  band,
  guides,
  joining,
  quiet,
  peers = [],
  agent,
}: OverlayProps) {
  const at = (b: Box, rot = 0): CSSProperties => ({ left: b.x * view.k + view.x, top: b.y * view.k + view.y, width: b.w * view.k, height: b.h * view.k, rotate: rot ? `${rot}deg` : undefined });
  const [one] = picked;
  const single = picked.length === 1 ? one : undefined;
  const locked = picked.length > 0 && picked.every((i) => i.lock);
  const handles = canEdit && !quiet && !locked;
  const ends = single?.kind === "line" ? endsOf(single, byId) : undefined;
  return (
    <div className="cv-over">
      {peers.map((peer) => {
        const items = peer.selection.flatMap((id) => byId.get(id) ?? []);
        if (!items.length) return null;
        const only = items.length === 1 ? items[0] : undefined;
        const box = only ? (only.kind === "line" ? boundsOf(only, byId) : only) : union(items.map((i) => boundsOf(i, byId)));
        const rot = only && only.kind !== "line" ? only.rot : 0;
        const color = paint(peer.color);
        return (
          <span key={`sel:${peer.id}`} className="cv-peer-sel" data-peer={peer.id} style={{ ...at(box, rot), "--peer": color } as CSSProperties}>
            <span className="cv-peer-tag">{peer.name}</span>
          </span>
        );
      })}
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
      {peers.map((peer) => peer.cursor && <Cursor key={`cur:${peer.id}`} id={peer.id} at={peer.cursor} view={view} color={peer.color} name={peer.name} />)}
      {agent && <Cursor id="agent" at={agent} view={view} color="purple" name="Agent" />}
    </div>
  );
}

/** Someone's cursor on the board, with their name. */
function Cursor({ id, at, view, color, name }: { id: string; at: Pt; view: View; color: Color; name: string }) {
  return (
    <span className="cv-peer-cursor" data-peer={id} style={{ transform: `translate(${at.x * view.k + view.x}px, ${at.y * view.k + view.y}px)`, "--peer": paint(color) } as CSSProperties}>
      <svg width="16" height="18" viewBox="0 0 18 20" aria-hidden>
        <path d="M2 1.5l13.5 7.2-6.1 1.6-3 5.9z" fill="var(--peer)" stroke="#fff" strokeWidth="1.5" strokeLinejoin="round" />
      </svg>
      <span className="cv-peer-tag">{name}</span>
    </span>
  );
}
