import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";

/** Between the bar and the icons it is for, and the least between it and the dock or the header. */
const GAP = 10;

/**
 * The picked apps' actions on Home: a bar centred under their icons, which scrolls with them. Over them where the dock
 * is in the way, and over the dock where the icons leave no room on either side.
 */
export function SelectBar({ ids, children }: { ids: string[]; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const place = () => {
    const bar = ref.current!;
    const home = bar.offsetParent!.getBoundingClientRect();
    const icons = ids.flatMap((id) => document.querySelector(`.app-grid > li[data-id="${CSS.escape(id)}"]`)?.getBoundingClientRect() ?? []);
    if (!icons.length) return;
    const top = Math.min(...icons.map((r) => r.top));
    const bottom = Math.max(...icons.map((r) => r.bottom));
    const middle = (Math.min(...icons.map((r) => r.left)) + Math.max(...icons.map((r) => r.right))) / 2;
    const header = document.querySelector(".header")?.getBoundingClientRect().bottom ?? 0;
    // The lowest it goes: clear of the dock.
    const low = (document.querySelector(".dock")?.getBoundingClientRect().top ?? innerHeight) - GAP - bar.offsetHeight;
    const under = bottom + GAP;
    const over = Math.min(top - GAP - bar.offsetHeight, low);
    // Under their middle, and never off Home's sides.
    const half = bar.offsetWidth / 2;
    bar.style.left = `${Math.max(8 + half, Math.min(middle - home.left, home.width - 8 - half))}px`;
    bar.style.top = `${(under <= low ? under : over >= header ? over : low) - home.top}px`;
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
    <div ref={ref} className="float-bar select-bar" role="toolbar" aria-label={ids.length === 1 ? "1 app selected" : `${ids.length} apps selected`}>
      {children}
    </div>
  );
}
