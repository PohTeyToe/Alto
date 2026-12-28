import { useEffect, useRef, useState, type KeyboardEvent, type RefObject, type TouchEvent, type WheelEvent } from "react";

/** Where the foot was this long ago is the foot for who goes down: words that come fast push it on ahead of them. */
const LATELY_MS = 300;
const UP = ["ArrowUp", "PageUp", "Home"];
const DOWN = ["ArrowDown", "PageDown", "End", " "];
const footOf = (box: Element) => box.scrollHeight - box.clientHeight;
const typing = (at: EventTarget) => (at as Element).matches("input, textarea, [contenteditable]");

/**
 * Whether a list whose newest is at its foot goes along with what comes. It does until the person goes up, from the first
 * sign of it on: the browser scrolls smoothly, and moving the list meanwhile would stop that. Only going down to the foot
 * (`edge` pixels from it, or less) takes it up again.
 */
function follow(edge: number) {
  let along = true;
  /** Where it was scrolled to last, by anyone, and how much was in it. */
  let top = 0;
  let high = 0;
  let finger = 0;
  let downAt = -Infinity;
  /** Where the foot has been since LATELY_MS ago, the oldest first. */
  let feet: { at: number; foot: number }[] = [];
  const goes = (box: Element, up: boolean) => {
    if (!up) downAt = performance.now();
    else if (box.scrollTop > 0) along = false;
  };
  return {
    get along() {
      return along;
    },
    set along(is: boolean) {
      along = is;
    },
    /** The page itself scrolled it: that says nothing of the person. */
    moved(box: Element): void {
      top = box.scrollTop;
      high = box.scrollHeight;
      feet = [{ at: performance.now(), foot: footOf(box) }];
    },
    /** What is in it, or the room for it, changed. */
    changed(box: Element): void {
      const now = performance.now();
      high = box.scrollHeight;
      feet.push({ at: now, foot: footOf(box) });
      while (feet.length > 1 && feet[1]!.at <= now - LATELY_MS) feet.shift();
    },
    onScroll(box: Element): void {
      // By its bar, say. Not where what is in it changed: a browser then moves it so that what is in view stays there.
      if (box.scrollTop < top) {
        if (box.scrollHeight === high && footOf(box) - box.scrollTop > 1) along = false;
      } else if (box.scrollTop > top) {
        const now = performance.now();
        while (feet.length > 1 && feet[1]!.at <= now - LATELY_MS) feet.shift();
        const foot = now - downAt < 1000 && feet[0] ? Math.min(feet[0].foot, footOf(box)) : footOf(box);
        if (box.scrollTop >= foot - edge) along = true;
      }
      top = box.scrollTop;
      high = box.scrollHeight;
    },
    onWheel(e: WheelEvent): void {
      // With ctrl it is a pinch, which zooms.
      if (e.deltaY && !e.ctrlKey) goes(e.currentTarget, e.deltaY < 0);
    },
    onTouchStart: (e: TouchEvent): void => void (finger = e.touches[0]!.clientY),
    onTouchMove(e: TouchEvent): void {
      const { clientY } = e.touches[0]!;
      if (clientY !== finger) goes(e.currentTarget, clientY > finger);
      finger = clientY;
    },
    onKeyDown(e: KeyboardEvent): void {
      if (typing(e.target)) return;
      if (UP.includes(e.key) || (e.key === " " && e.shiftKey)) goes(e.currentTarget, true);
      else if (DOWN.includes(e.key)) goes(e.currentTarget, false);
    },
  };
}

/**
 * Keeps the list `box` scrolls at its foot as what is in it grows (words that come, a picture that loads late) or its room
 * shrinks (a phone's keyboard), for as long as the person is there. `keep` does it at once, for an effect as something is
 * added. The handlers go on the element that scrolls. Where the page scrolls it itself, `moved` says so. `content`: another
 * value where the element in it is another one. `onKept`: it was put at its foot.
 */
export function useFoot(box: RefObject<HTMLElement | null>, edge: number, { content, onKept }: { content?: unknown; onKept?: () => void } = {}) {
  const [foot] = useState(() => follow(edge));
  const kept = useRef(onKept);
  kept.current = onKept;
  const keep = () => {
    const node = box.current;
    if (!node) return;
    foot.changed(node);
    if (!foot.along) return;
    node.scrollTop = node.scrollHeight;
    foot.moved(node);
    kept.current?.();
  };
  useEffect(() => {
    const node = box.current;
    if (!node) return;
    const sizes = new ResizeObserver(keep);
    sizes.observe(node);
    if (node.firstElementChild) sizes.observe(node.firstElementChild);
    return () => sizes.disconnect();
  }, [content]);
  const { onWheel, onTouchStart, onTouchMove, onKeyDown } = foot;
  return {
    /** Whether it goes along. */
    get along() {
      return foot.along;
    },
    set along(is: boolean) {
      foot.along = is;
    },
    keep,
    moved: () => box.current && foot.moved(box.current),
    handlers: { onScroll: () => box.current && foot.onScroll(box.current), onWheel, onTouchStart, onTouchMove, onKeyDown },
  };
}
