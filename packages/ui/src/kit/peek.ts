// A closed left panel that floats over the page while the pointer rests on its toggle, till it has left both: the kit's Panels
// (panels.tsx) and Alto's own sidebar (workers/dashboard/src/shell/sidebar/nav-sidebar.tsx). An entry of its own, so Alto's shell
// loads it without the panels.
import { useEffect, useRef, useState } from "react";

/** How long the pointer rests on the toggle before the panel floats in, how long after it left both the panel goes, and how long that takes. */
const REST_MS = 200;
const LEFT_MS = 300;
const SLIDE_MS = 300;
/** What keeps it there, wherever the pointer is: a menu or a dialog opened from it, or a drag of an edge. */
const STAYS = '[role=menu], [aria-modal="true"], dialog:modal, [data-sizing]';

/** "out": on its way out. */
export type Peek = "in" | "out" | undefined;

/** `on`: the panel is closed, and may float. `inside`: a selector of what the pointer may be on: the panel, and its toggle. `onRest`: the pointer came to the toggle, or left it. */
export function usePeek(on: boolean, inside: string): { peek: Peek; onRest: (on: boolean) => void } {
  const [peek, setPeek] = useState<Peek>();
  const rest = useRef<ReturnType<typeof setTimeout>>(undefined);
  // A press of the toggle ends a rest on it too.
  useEffect(() => () => clearTimeout(rest.current), [on]);
  if (!on && peek) setPeek(undefined);
  function onRest(to: boolean) {
    clearTimeout(rest.current);
    if (to && on) rest.current = setTimeout(() => setPeek("in"), REST_MS);
  }
  useEffect(() => {
    if (peek === "out") {
      const gone = setTimeout(() => setPeek(undefined), SLIDE_MS);
      return () => clearTimeout(gone);
    }
    if (!peek) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const leave = () => {
      if (document.querySelector(STAYS)) timer = setTimeout(leave, LEFT_MS);
      else setPeek("out");
    };
    const wait = () => {
      clearTimeout(timer);
      timer = setTimeout(leave, LEFT_MS);
    };
    const onOver = (e: Event) => {
      if (e.target instanceof Element && e.target.closest(`${inside}, [role=menu]`)) clearTimeout(timer);
      else wait();
    };
    // Out of the window.
    const onOut = (e: PointerEvent) => void (e.relatedTarget || wait());
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented && !document.querySelector(STAYS)) setPeek("out");
    };
    document.addEventListener("pointerover", onOver);
    document.addEventListener("pointerout", onOut);
    document.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("pointerover", onOver);
      document.removeEventListener("pointerout", onOut);
      document.removeEventListener("keydown", onKey);
    };
  }, [peek, inside]);
  return { peek, onRest };
}
