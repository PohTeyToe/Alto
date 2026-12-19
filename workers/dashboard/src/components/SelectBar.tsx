import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";

/** How high the bar is, and how far from the picked icons it floats. */
const TOOLS = 36;
const GAP = 12;

/**
 * The picked apps' toolbar on Home, as aiellie.apps' Apps floats its own (apps/apps/src/chosen.tsx): over their middle,
 * or under them where there is no room over them, and never off Home, under the header or over the dock. It scrolls
 * with them.
 */
export function SelectBar({ ids, children }: { ids: string[]; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const place = () => {
    const bar = ref.current!;
    const home = bar.offsetParent!.getBoundingClientRect();
    const icons = ids.flatMap((id) => document.querySelector(`.app-grid > li[data-id="${CSS.escape(id)}"]`)?.getBoundingClientRect() ?? []);
    if (!icons.length) return;
    const middle = (Math.min(...icons.map((r) => r.left)) + Math.max(...icons.map((r) => r.right))) / 2;
    // The highest it goes: clear of the header. The lowest: clear of the dock.
    const highest = (document.querySelector(".header")?.getBoundingClientRect().bottom ?? 0) + 4;
    const lowest = (document.querySelector(".dock")?.getBoundingClientRect().top ?? innerHeight) - 8 - TOOLS;
    const above = Math.min(...icons.map((r) => r.top)) - GAP - TOOLS;
    const below = Math.max(...icons.map((r) => r.bottom)) + GAP;
    const y = Math.max(highest, Math.min(above < highest && below <= lowest ? below : above, lowest));
    bar.style.maxWidth = `${home.width - 16}px`;
    bar.style.translate = `round(clamp(8px, ${Math.round(middle - home.left)}px - 50%, ${home.width - 8}px - 100%), 1px) ${Math.round(y - home.top)}px`;
  };
  // With every render of Home: its icons may have moved.
  useLayoutEffect(place);
  const placed = useRef(place);
  placed.current = place;
  // And on a resize, or a scroll of Home (its scroller, in capture): the icons move under the sticky dock, so where it
  // fits changes.
  useEffect(() => {
    const onMove = () => placed.current();
    window.addEventListener("resize", onMove);
    window.addEventListener("scroll", onMove, { capture: true, passive: true });
    return () => {
      window.removeEventListener("resize", onMove);
      window.removeEventListener("scroll", onMove, { capture: true });
    };
  }, []);
  return (
    <div ref={ref} className="select-bar" role="toolbar" aria-label={ids.length === 1 ? "1 app selected" : `${ids.length} apps selected`}>
      {children}
    </div>
  );
}
