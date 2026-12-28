import { IconButton, PEOPLE_COLORS, PersonBox, Tip } from "alto-ui/kit";
import type { HerePerson } from "alto-ui/here";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { fitRect, zoomAround } from "../../frame/src/model/viewport";
import type { Viewport } from "../../frame/src/model/types";
import type { State } from "../backend/src/host";
import { container, locate, type Frame, type Layer, type Op } from "./model";
import { resolve } from "./output";
import { Content } from "./render";

type Point = { x: number; y: number };
type Drag = Point & { view: Viewport; revision: number; id?: string; resize?: boolean; frame?: Frame; distance?: number };
type Drop = { op: Op; box: DOMRect };
type Props = {
  state: State; selected?: Layer; people: HerePerson[]; canEdit: boolean; focus?: { id: string };
  select: (id?: string) => void; edit: (ops: Op[], revision?: number) => Promise<boolean>;
  inspect: () => void; left: boolean; right: boolean;
};

function bounds(boards: Layer[]): Frame {
  const frames = boards.map((b) => b.frame!);
  const x = Math.min(...frames.map((f) => f.x)), y = Math.min(...frames.map((f) => f.y));
  return { x, y, width: Math.max(...frames.map((f) => f.x + f.width)) - x, height: Math.max(...frames.map((f) => f.y + f.height)) - y };
}

export const elementOf = (id: string) => document.querySelector<HTMLElement>('.design-world [data-layer="' + CSS.escape(id) + '"]');
const hit = (target: EventTarget | null) => (target as Element | null)?.closest<HTMLElement>("[data-layer],[data-board]");
const where = (rect: DOMRect) => ({ left: rect.left, top: rect.top, width: rect.width, height: rect.height });
const pinch = ([a, b]: Point[]) => ({ x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2, distance: Math.hypot(a!.x - b!.x, a!.y - b!.y) || 1 });

export function Canvas({ state, selected, edit, select, canEdit, people, inspect, focus, left, right }: Props) {
  const { doc, revision } = state;
  const canvas = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<Viewport>({ x: 0, y: 0, zoom: 1 });
  const [frame, setFrame] = useState<Frame>();
  const [drop, setDrop] = useState<Drop>();
  const [boxes, setBoxes] = useState<Record<string, DOMRect>>({});
  const drag = useRef<Drag>(undefined);
  const pointers = useRef(new Map<number, Point>()).current;
  const scenes = useMemo(() => doc.boards.map((board) => resolve(doc, board)), [doc]);
  const fit = (boards: Layer[]) => {
    if (!boards.length) return;
    const padding = innerWidth < 600 ? 26 : 64;
    const room = { width: innerWidth - (left ? 260 : 0) - (right ? 304 : 0), height: innerHeight - 112 };
    const v = fitRect(bounds(boards), room, padding);
    setView({ ...v, x: v.x + (left ? 260 : 0), y: v.y + 56 });
  };
  useLayoutEffect(() => {
    const board = doc.boards.find((b) => b.id === focus?.id);
    fit(board ? [board] : doc.boards);
  }, [focus, left, right, !!doc.boards.length]);
  useEffect(() => {
    const resize = () => fit(doc.boards);
    addEventListener("resize", resize);
    return () => removeEventListener("resize", resize);
  }, [doc, left, right]);
  useEffect(() => {
    const el = canvas.current!;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      setView((v) => e.ctrlKey || e.metaKey
        ? zoomAround(v, { x: e.clientX, y: e.clientY }, v.zoom * Math.exp(-e.deltaY / 180))
        : { ...v, x: v.x - e.deltaX, y: v.y - e.deltaY });
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);
  useLayoutEffect(() => {
    const ids = new Set([selected?.id, ...state.here.map((p) => p.selected)]);
    const measure = () => {
      const rects: Record<string, DOMRect> = {};
      for (const id of ids) {
        if (!id) continue;
        const el = elementOf(id);
        if (el) rects[id] = el.getBoundingClientRect();
      }
      setBoxes(rects);
    };
    measure();
    const observer = new ResizeObserver(measure);
    for (const id of ids) {
      const el = id && elementOf(id);
      if (el) observer.observe(el);
    }
    document.fonts.addEventListener("loadingdone", measure);
    return () => { observer.disconnect(); document.fonts.removeEventListener("loadingdone", measure); };
  }, [selected?.id, state.here, doc, frame, view]);

  const zoom = (factor: number) => setView(zoomAround(view, { x: innerWidth / 2, y: innerHeight / 2 }, view.zoom * factor));
  function down(e: PointerEvent<HTMLDivElement>) {
    if (e.button > 1) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const point = { x: e.clientX, y: e.clientY };
    pointers.set(e.pointerId, point);
    if (pointers.size > 1) {
      drag.current = { ...pinch([...pointers.values()]), view, revision };
      setFrame(undefined);
      setDrop(undefined);
      return;
    }
    const target = hit(e.target);
    const resize = (e.target as HTMLElement).hasAttribute("data-resize");
    const id = e.button === 1 ? undefined : resize ? selected?.id : target?.dataset.layer ?? target?.dataset.board;
    if (id) select(id);
    const n = id && canEdit ? locate(doc, id).node : undefined;
    drag.current = { ...point, id: n?.id, frame: n?.frame, view, revision, resize };
  }

  function destination(id: string, x: number, y: number): Drop | undefined {
    const el = hit(document.elementFromPoint(x, y));
    const target = el?.dataset.layer ?? el?.dataset.board;
    if (!target || !el || target === id || elementOf(id)?.contains(el)) return;
    const { node, parent, index } = locate(doc, target);
    const box = el.getBoundingClientRect();
    if (container(node)) return { op: { type: "move", id, parent: node.id }, box };
    if (!parent) return;
    const row = parent.style.flexDirection === "row";
    const after = row ? x > box.left + box.width / 2 : y > box.top + box.height / 2;
    const from = locate(doc, id);
    const at = index + Number(after) - Number(from.parent?.id === parent.id && from.index < index);
    const line = row ? new DOMRect(after ? box.right : box.left, box.top, 2, box.height) : new DOMRect(box.left, after ? box.bottom : box.top, box.width, 2);
    return { op: { type: "move", id, parent: parent.id, index: at }, box: line };
  }

  function move(e: PointerEvent<HTMLDivElement>) {
    const start = drag.current;
    if (!start || !pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (start.distance && pointers.size >= 2) {
      const p = pinch([...pointers.values()]);
      const v = zoomAround(start.view, start, start.view.zoom * p.distance / start.distance);
      setView({ ...v, x: v.x + p.x - start.x, y: v.y + p.y - start.y });
      return;
    }
    const dx = e.clientX - start.x, dy = e.clientY - start.y;
    if (!start.id) return setView({ ...start.view, x: start.view.x + dx, y: start.view.y + dy });
    if (revision !== start.revision) return;
    if (start.frame) {
      const f = start.frame;
      const w = Math.round(dx / start.view.zoom), h = Math.round(dy / start.view.zoom);
      const limit = (n: number) => Math.min(4096, Math.max(64, n));
      setFrame(start.resize ? { ...f, width: limit(f.width + w), height: limit(f.height + h) } : { ...f, x: f.x + w, y: f.y + h });
    } else setDrop(Math.hypot(dx, dy) > 5 ? destination(start.id, e.clientX, e.clientY) : undefined);
  }

  function end(e: PointerEvent<HTMLDivElement>) {
    pointers.delete(e.pointerId);
    const start = drag.current;
    drag.current = undefined;
    if (start && e.type === "pointerup" && !start.distance) {
      const moved = Math.hypot(e.clientX - start.x, e.clientY - start.y) > 3;
      if (!moved && !hit(e.target) && !start.id && !hit(document.elementFromPoint(e.clientX, e.clientY))) select();
      if (start.id && moved) {
        const op = frame ? { type: "set" as const, id: start.id, fields: { frame } } : drop?.op;
        if (op) void edit([op], start.revision);
      }
    }
    setFrame(undefined);
    setDrop(undefined);
  }

  const rect = selected && boxes[selected.id];
  return (
    <>
      <div ref={canvas} className="design-canvas" data-refocus="" tabIndex={0} aria-label="Design canvas"
        style={{ backgroundPosition: view.x + "px " + view.y + "px", backgroundSize: Math.max(10, 24 * view.zoom) + "px " + Math.max(10, 24 * view.zoom) + "px" }}
        onPointerDownCapture={down} onPointerMove={move} onPointerUp={end} onPointerCancel={end}
        onClickCapture={(e) => { e.preventDefault(); e.stopPropagation(); }} onDoubleClick={inspect}>
        <div className="design-world" style={{ transform: "translate(" + view.x + "px," + view.y + "px) scale(" + view.zoom + ")" }}>
          {doc.boards.map((board, i) => {
            const f = frame && drag.current?.id === board.id ? frame : board.frame!;
            return <div className="design-board" key={board.id} style={{ left: f.x, top: f.y, width: f.width, height: f.height }}>
              <div data-board={board.id} className="design-caption" style={{ scale: 1 / view.zoom, width: f.width * view.zoom }}>
                <span>{board.name}</span><span>{f.width} × {f.height}</span>
              </div>
              <div className="design-page"><Content view={scenes[i]!} /></div>
            </div>;
          })}
        </div>
        {people.map((p, i) => {
          const id = state.here.find((h) => h.user === p.id)?.selected;
          return !p.me && id && boxes[id] && <PersonBox key={p.id} person={{ ...p, color: PEOPLE_COLORS[i % PEOPLE_COLORS.length]! }} className="design-peer" style={where(boxes[id]!)}>{null}</PersonBox>;
        })}
        {rect && <div className="design-outline" style={where(rect)}>
          {selected.frame && canEdit && <div data-resize="" aria-label="Resize artboard" />}
          <span>{Math.round(rect.width / view.zoom)} × {Math.round(rect.height / view.zoom)}</span>
        </div>}
        {drop && <div className="design-drop" style={where(drop.box)} />}
      </div>
      <div className="pill design-zoom">
        <IconButton icon="minus" label="Zoom out" onClick={() => zoom(0.8)} />
        <Tip label="Fit all artboards"><button type="button" className="tb" onClick={() => fit(doc.boards)}>{Math.round(view.zoom * 100)}%</button></Tip>
        <IconButton icon="plus" label="Zoom in" onClick={() => zoom(1.25)} />
      </div>
    </>
  );
}
