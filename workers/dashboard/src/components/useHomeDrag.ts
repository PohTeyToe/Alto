import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { flushSync } from "react-dom";

/** How long a touch must hold still to pick an icon up. */
const LIFT_MS = 400;
const MOUSE_SLOP = 4;
const TOUCH_SLOP = 10;
/** Time for the other icons to slide to their new places, and for a dropped one to settle into its own. */
const SLIDE_MS = 200;
const EASE = "cubic-bezier(0.2, 0.8, 0.2, 1)";
/** How far above the dock an icon's centre still counts as over it. */
const DOCK_REACH = 12;

/** Where Home's icons are: their ids in the grid's order, and in the dock's. */
export interface HomeLayout {
  grid: string[];
  dock: string[];
}
type Zone = keyof HomeLayout;

interface Options {
  layout: HomeLayout;
  /** The most the dock holds: an icon dragged over a full dock stays in the grid. */
  dockMax: number;
  /** A touch held still long enough: the icon is up, show its menu. */
  onLift: (id: string, x: number, y: number) => void;
  /** The icon started moving; hide anything the lift showed. */
  onDragStart: () => void;
  /** Mid-drag, the icon is over a new place. Called inside flushSync, so render `layout` from it. */
  onMove: (layout: HomeLayout) => void;
  /** Let go. `changed`: somewhere other than where it was picked up. */
  onDrop: (layout: HomeLayout, changed: boolean) => void;
}

interface Gesture {
  id: string;
  pointerId: number;
  touch: boolean;
  phase: "pending" | "lifted" | "dragging";
  startX: number;
  startY: number;
  x: number;
  y: number;
  timer?: number;
  /** The pointer, from the icon's top left corner, when the drag began. */
  grabX: number;
  grabY: number;
  /** The layout when the drag began. */
  from: HomeLayout;
  /** What the touch began on: it keeps getting the touch's moves, also once a move between the grid and the dock has taken it off the page. */
  target: EventTarget | null;
}

const reducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Where an element is laid out: its box without the transform a slide or a drag has on it now. */
function resting(el: HTMLElement) {
  const r = el.getBoundingClientRect();
  const m = new DOMMatrixReadOnly(getComputedStyle(el).transform);
  return { left: r.left - m.m41, top: r.top - m.m42, width: r.width, height: r.height };
}

const same = (a: HomeLayout, b: HomeLayout) => a.grid.join() === b.grid.join() && a.dock.join() === b.dock.join();

/**
 * Drag-to-move for Home's icons, `<li data-id>` in two lists: the grid and the dock. An icon moves among its list's
 * others, or into the other list, as on a phone's home screen.
 *
 * A mouse drag starts after a few pixels. A touch has to hold still for LIFT_MS first, so a swipe still scrolls and a
 * tap still opens. While an icon is dragged the page shows where it would land: each time it is over a new place the
 * layout changes (onMove), and the others slide there from where they were (FLIP). The tab strip's own drag is
 * useReorder.
 */
export function useHomeDrag(options: Options) {
  const opts = useRef(options);
  opts.current = options;
  const grid = useRef<HTMLUListElement>(null);
  const dock = useRef<HTMLUListElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const suppressClick = useRef(false);

  const [api] = useState(() => {
    const lists = () => [grid.current, dock.current].filter((el): el is HTMLUListElement => el !== null);
    const cells = (list: HTMLElement | null) => ([...(list?.children ?? [])] as HTMLElement[]).filter((li) => li.dataset.id);
    const find = (id: string) => lists().flatMap(cells).find((li) => li.dataset.id === id);

    function lift() {
      const s = gesture.current;
      if (!s || s.phase !== "pending") return;
      s.phase = "lifted";
      suppressClick.current = true;
      find(s.id)?.classList.add("is-lifted");
      opts.current.onLift(s.id, s.x, s.y);
    }

    function begin(s: Gesture) {
      const li = find(s.id);
      if (!li) return end();
      const r = li.getBoundingClientRect();
      s.grabX = s.startX - r.left;
      s.grabY = s.startY - r.top;
      s.from = opts.current.layout;
      s.phase = "dragging";
      suppressClick.current = true;
      for (const list of lists()) list.classList.add("reordering");
      document.documentElement.classList.add("app-reordering");
      opts.current.onDragStart();
      follow(s);
    }

    /** Puts the dragged icon under the pointer, wherever the layout has it now. Answers its centre. */
    function follow(s: Gesture) {
      const li = find(s.id);
      if (!li) return undefined;
      li.classList.remove("is-lifted");
      li.classList.add("is-dragging");
      li.style.transition = "none";
      li.style.transform = "";
      const r = li.getBoundingClientRect();
      const left = s.x - s.grabX;
      const top = s.y - s.grabY;
      li.style.transform = `translate(${left - r.left}px, ${top - r.top}px)`;
      return { x: left + r.width / 2, y: top + r.height / 2 };
    }

    /** Where the dragged icon, its centre at (x, y), would land: the list it is over, and its place among that list's icons. */
    function place(s: Gesture, x: number, y: number): { zone: Zone; index: number } {
      const { layout, dockMax } = opts.current;
      const was: Zone = layout.dock.includes(s.id) ? "dock" : "grid";
      const d = dock.current?.getBoundingClientRect();
      let zone: Zone = d && y > d.top - DOCK_REACH ? "dock" : "grid";
      if (zone === "dock" && was !== "dock" && layout.dock.length >= dockMax) zone = "grid";
      const all = cells(zone === "dock" ? dock.current : grid.current).map((li) => ({ id: li.dataset.id!, ...resting(li) }));
      // Among its own list: the cell nearest it, its own included. From the other list: beside the nearest icon.
      let near = -1;
      let best = Infinity;
      all.forEach((c, i) => {
        const dist = (c.left + c.width / 2 - x) ** 2 + (c.top + c.height / 2 - y) ** 2;
        if (dist < best) {
          best = dist;
          near = i;
        }
      });
      if (near < 0) return { zone, index: 0 };
      if (zone === was) return { zone, index: near };
      const c = all[near];
      return { zone, index: x > c.left + c.width / 2 ? near + 1 : near };
    }

    /** The layout changes under the drag: every other icon slides to its new place from where it shows now. */
    function move(s: Gesture, zone: Zone, index: number) {
      const { layout } = opts.current;
      const next: HomeLayout = { grid: layout.grid.filter((id) => id !== s.id), dock: layout.dock.filter((id) => id !== s.id) };
      next[zone].splice(index, 0, s.id);
      if (same(next, layout)) return;
      const before = new Map(lists().flatMap(cells).map((li) => [li.dataset.id!, li.getBoundingClientRect()]));
      flushSync(() => opts.current.onMove(next));
      const slide = !reducedMotion();
      const moved: HTMLElement[] = [];
      for (const li of lists().flatMap(cells)) {
        if (li.dataset.id === s.id) continue;
        li.style.transition = "none";
        li.style.transform = "";
        const old = before.get(li.dataset.id!);
        if (!old || !slide) continue;
        const now = li.getBoundingClientRect();
        const dx = old.left - now.left;
        const dy = old.top - now.top;
        if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
        li.style.transform = `translate(${dx}px, ${dy}px)`;
        moved.push(li);
      }
      follow(s);
      if (!moved.length) return;
      void moved[0].offsetWidth; // apply the old positions before the slide
      for (const li of moved) {
        li.style.transition = `transform ${SLIDE_MS}ms ${EASE}`;
        li.style.transform = "";
      }
    }

    function onMove(e: PointerEvent) {
      const s = gesture.current;
      if (!s || e.pointerId !== s.pointerId) return;
      s.x = e.clientX;
      s.y = e.clientY;
      const dist = Math.hypot(s.x - s.startX, s.y - s.startY);
      if (s.phase === "pending") {
        // A touch that moves before the hold is a scroll; leave it alone.
        if (s.touch) {
          if (dist > TOUCH_SLOP) end();
        } else if (dist > MOUSE_SLOP) {
          begin(s);
        }
      } else if (s.phase === "lifted") {
        if (dist > TOUCH_SLOP / 2) begin(s);
      }
      if (s.phase !== "dragging" || gesture.current !== s) return;
      const at = follow(s);
      if (!at) return;
      const to = place(s, at.x, at.y);
      move(s, to.zone, to.index);
    }

    function onUp(e: PointerEvent) {
      const s = gesture.current;
      if (s && e.pointerId === s.pointerId) end();
    }

    /** Once an icon is up, a moving finger drags it instead of scrolling. */
    function onTouchMove(e: Event) {
      const p = gesture.current?.phase;
      if (p === "lifted" || p === "dragging") e.preventDefault();
    }

    function listen(on: boolean, s: Gesture) {
      const set = on ? "addEventListener" : "removeEventListener";
      window[set]("pointermove", onMove as EventListener);
      window[set]("pointerup", onUp as EventListener);
      window[set]("pointercancel", onUp as EventListener);
      if (s.touch) s.target?.[set]("touchmove", onTouchMove, { passive: false });
    }

    /** The gesture is over. A dragged icon stays where the layout has it, and glides there from under the pointer. */
    function end() {
      const s = gesture.current;
      if (!s) return;
      gesture.current = null;
      listen(false, s);
      clearTimeout(s.timer);
      const li = find(s.id);
      li?.classList.remove("is-lifted");
      if (s.phase !== "dragging") return;
      for (const list of lists()) list.classList.remove("reordering");
      document.documentElement.classList.remove("app-reordering");
      if (li) {
        const shown = li.getBoundingClientRect();
        li.classList.remove("is-dragging");
        li.style.transition = "none";
        li.style.transform = "";
        const home = li.getBoundingClientRect();
        if (!reducedMotion() && (Math.abs(shown.left - home.left) > 0.5 || Math.abs(shown.top - home.top) > 0.5)) {
          li.classList.add("is-settling");
          li.style.transform = `translate(${shown.left - home.left}px, ${shown.top - home.top}px)`;
          void li.offsetWidth;
          li.style.transition = `transform ${SLIDE_MS}ms ${EASE}`;
          li.style.transform = "";
          window.setTimeout(() => {
            li.classList.remove("is-settling");
            li.style.transition = "";
          }, SLIDE_MS + 40);
        }
      }
      // The slides are done: no icon keeps a style of the drag's.
      const slid = lists().flatMap(cells).filter((el) => el !== li);
      window.setTimeout(() => {
        if (gesture.current?.phase === "dragging") return;
        for (const el of slid) el.style.transition = el.style.transform = "";
      }, SLIDE_MS + 40);
      const { layout } = opts.current;
      opts.current.onDrop(layout, !same(layout, s.from));
    }

    return {
      /** The grid's list and the dock's. */
      grid,
      dock,
      /** Attach to each icon's pointerdown. */
      onPointerDown(id: string, e: ReactPointerEvent) {
        suppressClick.current = false;
        if (gesture.current) return;
        if (e.pointerType === "mouse" && e.button !== 0) return;
        const touch = e.pointerType !== "mouse";
        const s: Gesture = {
          id,
          pointerId: e.pointerId,
          touch,
          phase: "pending",
          startX: e.clientX,
          startY: e.clientY,
          x: e.clientX,
          y: e.clientY,
          grabX: 0,
          grabY: 0,
          from: opts.current.layout,
          target: e.target,
        };
        gesture.current = s;
        if (touch) s.timer = window.setTimeout(lift, LIFT_MS);
        listen(true, s);
      },
      /** True once for a click that ends a lift or a drag; skip opening. A keyboard click (`detail` 0) never ends one. */
      consumeClick(detail = 1) {
        const v = suppressClick.current && detail !== 0;
        suppressClick.current = false;
        return v;
      },
      dispose: end,
    };
  });

  useEffect(() => () => api.dispose(), [api]);

  return api;
}

/** What AppGrid needs of the drag (components/HomeSheets.tsx). */
export type HomeDrag = Pick<ReturnType<typeof useHomeDrag>, "onPointerDown" | "consumeClick">;
