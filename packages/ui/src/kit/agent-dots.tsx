// An assistant's eyes. On their own so a page that doesn't load the rest of the kit draws them too: Alto's shell, in its corner
// (workers/dashboard/src/layout.tsx). Their look is agent-dots.css, in the kit's tokens that the shell has as well (shared.css --kit-*).
import { useRef, useState, type ComponentProps, type CSSProperties } from "react";
import { cx } from "./cx";
import { Glass } from "./glass";
import { usePointer } from "./pointer";
import "./agent-dots.css";

type Looks = { label?: string; looking?: boolean; speaking?: boolean; size?: number; pill?: boolean; glass?: boolean; still?: boolean };
/**
 * An assistant as two eyes, which follow the pointer and blink under it and when pressed. `looking`: down, at what it writes under them.
 * `speaking`: they shimmer. `still`: they neither follow nor blink, for eyes that are always in view, as a corner's. `pill`: it floats over the page, in the ground, shadow and height of a pill;
 * `glass`: of glass instead, for a button. With no `onClick` it is a picture;
 * with one, a button, which takes what a button does, its `children` over the eyes.
 */
export function AgentDots({ label = "Assistant", looking, speaking, pill, glass, still, size = pill ? 32 : 36, className, onClick, children, ...rest }: Looks & Omit<ComponentProps<"button">, "style" | "type">) {
  const eyes = useRef<HTMLSpanElement>(null);
  const [blinks, setBlinks] = useState(0);
  usePointer((toX, toY) => {
    const self = eyes.current!;
    const box = self.parentElement!.getBoundingClientRect();
    const [x, y] = [toX - box.left - box.width / 2, toY - box.top - box.height / 2];
    const far = Math.hypot(x, y) || 1;
    const reach = (Math.min(1, far / 120) * size) / 10 / far;
    self.style.translate = `${x * reach}px ${y * reach}px`;
  }, looking || still);
  const look = { className: cx("agent-dots", glass ? "is-clear" : pill && "is-pill", looking && "is-looking", speaking && "is-speaking", still && "is-still", className), "aria-label": label, style: { "--size": `${size}px` } as CSSProperties };
  const inside = (
    <span ref={eyes} className="agent-eyes" style={looking ? { translate: `0 ${size * 0.14}px` } : undefined}>
      {/* New ones for each press, so that it blinks again. */}
      <i key={`${blinks} left`} data-blink={blinks || undefined} />
      <i key={`${blinks} right`} data-blink={blinks || undefined} />
    </span>
  );
  if (!onClick)
    return (
      <span role="img" {...look}>
        {inside}
      </span>
    );
  const button = (
    <button
      type="button"
      {...rest}
      {...look}
      onClick={(e) => {
        if (!still) setBlinks(blinks + 1);
        onClick(e);
      }}
    >
      {inside}
      {children}
    </button>
  );
  if (!glass) return button;
  return (
    <Glass live>
      {button}
    </Glass>
  );
}
