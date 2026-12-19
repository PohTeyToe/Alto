// Alto, the shell's mascot, and its mark (public/icons/icon.svg is this face, still; the PNGs beside it are drawn from
// it), alive: a circle with two dot eyes. The eyes follow the pointer and blink now and then; reduced motion holds
// them still (styles.css .alto-face). Drawn in the ink and the ground, so it reads on any wallpaper, light or dark.
import { useEffect, useRef } from "react";
import { watchPointer } from "./Critter";

/** How far the eyes go toward the pointer, on the mark's 40 grid. */
const REACH = 2.2;

export function AltoFace({ size = 48 }: { size?: number }) {
  const svg = useRef<SVGSVGElement>(null);
  const eyes = useRef<SVGGElement>(null);
  useEffect(
    () =>
      watchPointer((point) => {
        const el = svg.current;
        const pair = eyes.current;
        if (!el || !pair) return;
        if (!point) return void (pair.style.transform = "");
        const rect = el.getBoundingClientRect();
        if (!rect.width) return;
        // From between the eyes, toward the pointer: further as it is further, up to the reach.
        const k = 40 / rect.width;
        const dx = (point.x - rect.left) * k - 20;
        const dy = (point.y - rect.top) * k - 17.5;
        const dist = Math.sqrt(dx * dx + dy * dy) || 1;
        const go = Math.min(REACH, dist * 0.03);
        pair.style.transform = `translate(${((dx / dist) * go).toFixed(2)}px,${((dy / dist) * go).toFixed(2)}px)`;
      }),
    [],
  );
  return (
    <svg ref={svg} viewBox="0 0 40 40" className="alto-face" width={size} height={size} aria-hidden>
      <circle cx="20" cy="20" r="20" className="alto-face-head" />
      <g ref={eyes} className="alto-face-eyes">
        <circle cx="15.2" cy="17.5" r="3" />
        <circle cx="24.8" cy="17.5" r="3" />
      </g>
    </svg>
  );
}
