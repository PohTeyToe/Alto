import { useEffect, useEffectEvent } from "react";

/** Calls `look` with where the pointer is, each time it moves anywhere on the page. `off`: not now. */
export function usePointer(look: (x: number, y: number) => void, off?: boolean) {
  const moved = useEffectEvent((e: PointerEvent) => look(e.clientX, e.clientY));
  useEffect(() => {
    if (off) return;
    const listen = (e: PointerEvent) => moved(e);
    window.addEventListener("pointermove", listen, { passive: true });
    return () => window.removeEventListener("pointermove", listen);
  }, [off]);
}
