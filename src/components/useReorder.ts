import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { flushSync } from "react-dom";

/** How long a touch must hold still to pick an icon up. */
export const LIFT_MS = 400;
const MOUSE_SLOP = 4;
const TOUCH_SLOP = 10;
/** Time for a dropped icon to glide into its slot. Matches the CSS. */
const SETTLE_MS = 180;

type Phase = "pending" | "lifted" | "dragging" | "settling";

interface Slot {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Gesture {
  id: string;
  pointerId: number;
  touch: boolean;
  phase: Phase;
  startX: number;
  startY: number;
  x: number;
  y: number;
  timer?: number;
  /** Grid children, in DOM order, captured when the drag starts. */
  lis: HTMLElement[];
  /** Their positions relative to the grid, untransformed. */
  slots: Slot[];
  from: number;
  to: number;
  grabX: number;
  grabY: number;
  /** Strip mode: the strip's scrollLeft when the drag began. */
  scroll0: number;
  /** Strip mode: the auto-scroll animation frame. */
  raf?: number;
}

export interface ReorderOptions<T> {
  items: T[];
  getId: (item: T) => string;
  /** A touch held still long enough: the icon is up, show its menu. */
  onLift: (item: T, x: number, y: number) => void;
  /** The icon started moving; hide anything the lift showed. */
  onDragStart: () => void;
  /** Dropped somewhere new. Called inside flushSync, so update state here. */
  onReorder: (items: T[]) => void;
  /**
   * "x": a one-row strip of items with different widths (tabs). The item
   * only moves sideways, stays inside the strip, the strip auto-scrolls near
   * its edges, and the drop glides into place (FLIP). Default: a grid of
   * equal cells.
   */
  axis?: "x";
}

const reducedMotion = () =>
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
/** Strip mode: how close to an edge auto-scroll starts, and its top speed. */
const EDGE_PX = 32;
const SCROLL_PX = 12;

/**
 * Drag-to-reorder for a grid of `<li data-id>` items.
 *
 * Mouse drags start after a few pixels of movement. Touch has to hold still
 * for LIFT_MS first, so a swipe still scrolls and a tap still opens. During
 * a drag the DOM order never changes: every item is moved with a transform
 * into its preview slot, and the new order is committed on drop.
 */
export function useReorder<T>(options: ReorderOptions<T>) {
  const opts = useRef(options);
  opts.current = options;
  const gridRef = useRef<HTMLUListElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const suppressClick = useRef(false);

  const [api] = useState(() => {
    const item = (id: string) => opts.current.items.find((i) => opts.current.getId(i) === id);

    function lift() {
      const s = gesture.current;
      if (!s || s.phase !== "pending") return;
      s.phase = "lifted";
      suppressClick.current = true;
      liOf(s.id)?.classList.add("is-lifted");
      const found = item(s.id);
      if (found) opts.current.onLift(found, s.x, s.y);
    }

    function liOf(id: string) {
      return gridRef.current?.querySelector<HTMLElement>(`:scope > li[data-id="${CSS.escape(id)}"]`);
    }

    function begin(s: Gesture) {
      const grid = gridRef.current;
      if (!grid) return end(false);
      const g = grid.getBoundingClientRect();
      s.lis = [...grid.children] as HTMLElement[];
      s.slots = s.lis.map((li) => {
        const r = li.getBoundingClientRect();
        return { x: r.left - g.left, y: r.top - g.top, w: r.width, h: r.height };
      });
      s.from = s.to = s.lis.findIndex((li) => li.dataset.id === s.id);
      if (s.from < 0) return end(false);
      s.grabX = s.startX - g.left - s.slots[s.from].x;
      s.grabY = s.startY - g.top - s.slots[s.from].y;
      s.scroll0 = grid.scrollLeft;
      s.phase = "dragging";
      suppressClick.current = true;
      // Keep getting moves when the pointer crosses an iframe (an open app).
      try {
        s.lis[s.from].setPointerCapture(s.pointerId);
      } catch {
        // The pointer is already gone.
      }
      grid.classList.add("reordering");
      s.lis[s.from].classList.add("is-dragging");
      s.lis[s.from].classList.remove("is-lifted");
      document.documentElement.classList.add("app-reordering");
      opts.current.onDragStart();
      update(s);
      if (opts.current.axis === "x") autoScroll(s);
    }

    /** Strip mode: scrolls the strip while the pointer is near an edge. */
    function autoScroll(s: Gesture) {
      const step = () => {
        const grid = gridRef.current;
        if (!grid || gesture.current !== s || s.phase !== "dragging") return;
        const g = grid.getBoundingClientRect();
        const left = s.x - g.left;
        const right = g.right - s.x;
        let v = 0;
        if (left < EDGE_PX) v = -SCROLL_PX * (1 - Math.max(0, left) / EDGE_PX);
        else if (right < EDGE_PX) v = SCROLL_PX * (1 - Math.max(0, right) / EDGE_PX);
        if (v) {
          const before = grid.scrollLeft;
          grid.scrollLeft += v;
          if (grid.scrollLeft !== before) update(s);
        }
        s.raf = requestAnimationFrame(step);
      };
      s.raf = requestAnimationFrame(step);
    }

    /** Strip mode: x of every item when the items are laid out in `order`. */
    function packed(s: Gesture, order: number[]): number[] {
      const first = s.slots[0];
      const gap = s.slots.length > 1 ? s.slots[1].x - first.x - first.w : 0;
      const xs: number[] = [];
      let cursor = first.x;
      for (const i of order) {
        xs[i] = cursor;
        cursor += s.slots[i].w + gap;
      }
      return xs;
    }

    function orderFor(s: Gesture, to = s.to): number[] {
      const order = s.lis.map((_, i) => i).filter((i) => i !== s.from);
      order.splice(to, 0, s.from);
      return order;
    }

    function updateStrip(s: Gesture) {
      const grid = gridRef.current!;
      const g = grid.getBoundingClientRect();
      const self = s.slots[s.from];
      // Content coordinates: the strip may have scrolled since the drag began.
      const scrolled = grid.scrollLeft - s.scroll0;
      const last = s.slots[s.slots.length - 1];
      const visibleLeft = scrolled + grid.clientLeft;
      const visibleRight = scrolled + grid.clientLeft + grid.clientWidth;
      const min = Math.max(s.slots[0].x, Math.min(visibleLeft, last.x + last.w - self.w));
      const max = Math.min(last.x + last.w - self.w, Math.max(visibleRight - self.w, s.slots[0].x));
      const left = Math.min(max, Math.max(min, s.x - g.left - s.grabX + scrolled));
      s.lis[s.from].style.transform = `translate(${left - self.x}px, 0px)`;

      // Its slot: the one whose packed position is nearest to where it is.
      // (Comparing centres breaks when widths differ.)
      let to = s.to;
      let best = Infinity;
      for (let t = 0; t < s.lis.length; t++) {
        const d = Math.abs(packed(s, orderFor(s, t))[s.from] - left);
        if (d < best) {
          best = d;
          to = t;
        }
      }
      if (to !== s.to) {
        s.to = to;
        const xs = packed(s, orderFor(s));
        s.lis.forEach((li, i) => {
          if (i === s.from) return;
          const dx = xs[i] - s.slots[i].x;
          li.style.transform = dx ? `translate(${dx}px, 0px)` : "";
        });
      }
    }

    function update(s: Gesture) {
      if (opts.current.axis === "x") return updateStrip(s);
      const g = gridRef.current!.getBoundingClientRect();
      const self = s.slots[s.from];
      const left = s.x - g.left - s.grabX;
      const top = s.y - g.top - s.grabY;
      s.lis[s.from].style.transform = `translate(${left - self.x}px, ${top - self.y}px)`;

      // The slot nearest the icon's centre is where it would land.
      const cx = left + self.w / 2;
      const cy = top + self.h / 2;
      let best = s.to;
      let bestDist = Infinity;
      s.slots.forEach((slot, i) => {
        const d = (slot.x + slot.w / 2 - cx) ** 2 + (slot.y + slot.h / 2 - cy) ** 2;
        if (d < bestDist) {
          bestDist = d;
          best = i;
        }
      });
      if (best !== s.to) {
        s.to = best;
        layout(s);
      }
    }

    /** Slides every other item into its preview slot. */
    function layout(s: Gesture) {
      s.lis.forEach((li, i) => {
        if (i === s.from) return;
        let j = i;
        if (s.from < s.to && i > s.from && i <= s.to) j = i - 1;
        if (s.to < s.from && i >= s.to && i < s.from) j = i + 1;
        const dx = s.slots[j].x - s.slots[i].x;
        const dy = s.slots[j].y - s.slots[i].y;
        li.style.transform = dx || dy ? `translate(${dx}px, ${dy}px)` : "";
      });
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
          if (dist > TOUCH_SLOP) end(false);
        } else if (dist > MOUSE_SLOP) {
          begin(s);
        }
      } else if (s.phase === "lifted") {
        if (dist > TOUCH_SLOP / 2) begin(s);
      } else if (s.phase === "dragging") {
        update(s);
      }
    }

    function onUp(e: PointerEvent) {
      const s = gesture.current;
      if (s && e.pointerId === s.pointerId) end(true);
    }

    function listen(on: boolean) {
      if (on) {
        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onUp);
        window.addEventListener("pointercancel", onUp);
      } else {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onUp);
      }
    }

    function end(drop: boolean) {
      const s = gesture.current;
      if (!s) return;
      listen(false);
      clearTimeout(s.timer);
      if (s.raf) cancelAnimationFrame(s.raf);
      if (s.phase === "dragging" && drop && opts.current.axis === "x") return flipDrop(s);
      if (s.phase !== "dragging" || !drop) {
        if (s.phase === "dragging") reset(s);
        liOf(s.id)?.classList.remove("is-lifted");
        gesture.current = null;
        return;
      }
      // Glide into the slot, then commit the order.
      s.phase = "settling";
      const li = s.lis[s.from];
      const self = s.slots[s.from];
      const target = s.slots[s.to];
      li.classList.add("is-settling");
      li.style.transform = `translate(${target.x - self.x}px, ${target.y - self.y}px)`;
      window.setTimeout(() => finish(s), SETTLE_MS);
    }

    /**
     * Strip mode drop: commit the new order at once, then FLIP. Every item is
     * measured where it shows now (the dragged one under the pointer), the
     * DOM is reordered, each is measured again and moved back by the
     * difference, then all glide to zero. Nothing jumps whatever the widths.
     */
    function flipDrop(s: Gesture) {
      const before = new Map(s.lis.map((li) => [li, li.getBoundingClientRect().left]));
      const dragged = s.lis[s.from];
      finish(s);
      if (reducedMotion()) return;
      const moved: HTMLElement[] = [];
      for (const li of s.lis) {
        const dx = before.get(li)! - li.getBoundingClientRect().left;
        if (Math.abs(dx) < 0.5) continue;
        li.style.transition = "none";
        li.style.transform = `translate(${dx}px, 0px)`;
        moved.push(li);
      }
      if (moved.length === 0) return;
      dragged.classList.add("is-settling");
      void dragged.offsetWidth; // apply the inverted positions before animating
      for (const li of moved) {
        li.style.transition = `transform ${SETTLE_MS}ms cubic-bezier(0.2, 0.8, 0.2, 1)`;
        li.style.transform = "";
      }
      window.setTimeout(() => {
        for (const li of moved) li.style.transition = "";
        dragged.classList.remove("is-settling");
      }, SETTLE_MS + 40);
    }

    function reset(s: Gesture) {
      gridRef.current?.classList.remove("reordering");
      document.documentElement.classList.remove("app-reordering");
      for (const li of s.lis) {
        li.style.transform = "";
        li.classList.remove("is-dragging", "is-settling", "is-lifted");
      }
    }

    function finish(s: Gesture) {
      const items = opts.current.items;
      const ids = items.map(opts.current.getId);
      // Transforms and DOM order change in one task, so nothing flashes.
      reset(s);
      gesture.current = null;
      if (s.from !== s.to && ids[s.from] === s.id) {
        const next = [...items];
        const [moved] = next.splice(s.from, 1);
        next.splice(s.to, 0, moved);
        flushSync(() => opts.current.onReorder(next));
      }
    }

    return {
      gridRef,
      /** Attach to each item's pointerdown. */
      onPointerDown(id: string, e: ReactPointerEvent) {
        suppressClick.current = false;
        if (gesture.current) return;
        if (e.pointerType === "mouse" && e.button !== 0) return;
        const touch = e.pointerType !== "mouse";
        gesture.current = {
          id,
          pointerId: e.pointerId,
          touch,
          phase: "pending",
          startX: e.clientX,
          startY: e.clientY,
          x: e.clientX,
          y: e.clientY,
          lis: [],
          slots: [],
          from: -1,
          to: -1,
          grabX: 0,
          grabY: 0,
          scroll0: 0,
        };
        if (touch) gesture.current.timer = window.setTimeout(lift, LIFT_MS);
        listen(true);
      },
      /** True once for a click that ends a lift or a drag; skip opening. */
      consumeClick() {
        const v = suppressClick.current;
        suppressClick.current = false;
        return v;
      },
      /** A touch is down on an icon, so the native long-press menu is ours. */
      touchActive() {
        return !!gesture.current?.touch;
      },
      /** Dragging or settling; hold off on replacing the list. */
      busy() {
        const p = gesture.current?.phase;
        return p === "dragging" || p === "settling";
      },
      dispose() {
        const s = gesture.current;
        if (!s) return;
        listen(false);
        clearTimeout(s.timer);
        if (s.raf) cancelAnimationFrame(s.raf);
        reset(s);
        gesture.current = null;
      },
    };
  });

  // Once an icon is up, a moving finger drags it instead of scrolling. This
  // listener has to exist before the touch starts, or the browser will have
  // already decided to scroll.
  useEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;
    const onTouchMove = (e: TouchEvent) => {
      const p = gesture.current?.phase;
      if (p === "lifted" || p === "dragging" || p === "settling") e.preventDefault();
    };
    grid.addEventListener("touchmove", onTouchMove, { passive: false });
    return () => grid.removeEventListener("touchmove", onTouchMove);
  });

  useEffect(() => () => api.dispose(), [api]);

  return api;
}
