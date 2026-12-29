import { useEffectEvent, useLayoutEffect } from "react";

/** Calls `look` with where the pointer is, each time it moves anywhere on the page. `off`: not now. */
export function usePointer(look: (x: number, y: number) => void, off?: boolean) {
  const moved = useEffectEvent((e: PointerEvent) => look(e.clientX, e.clientY));
  // Before the browser goes on: `useEffect` stops listening a moment after what `look` moves is gone, and the pointer may move in between.
  useLayoutEffect(() => {
    if (off) return;
    const listen = (e: PointerEvent) => moved(e);
    window.addEventListener("pointermove", listen, { passive: true });
    return () => window.removeEventListener("pointermove", listen);
  }, [off]);
}
