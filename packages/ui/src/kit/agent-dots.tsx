import { useRef, useState, type CSSProperties } from "react";
import { cx } from "./cx";
import { usePointer } from "./pointer";
import "./agent-dots.css";

/** An assistant as two eyes, which follow the pointer and blink under it and when pressed. `looking`: down, at what it writes under them. `speaking`: they shimmer. With no `onClick` it is a picture. */
export function AgentDots({ label = "Assistant", looking, speaking, size = 36, onClick }: { label?: string; looking?: boolean; speaking?: boolean; size?: number; onClick?: () => void }) {
  const eyes = useRef<HTMLSpanElement>(null);
  const [blinks, setBlinks] = useState(0);
  usePointer((toX, toY) => {
    const self = eyes.current!;
    const box = self.parentElement!.getBoundingClientRect();
    const [x, y] = [toX - box.left - box.width / 2, toY - box.top - box.height / 2];
    const far = Math.hypot(x, y) || 1;
    const reach = (Math.min(1, far / 120) * size) / 10 / far;
    self.style.translate = `${x * reach}px ${y * reach}px`;
  }, looking);
  const look = { className: cx("agent-dots", looking && "is-looking", speaking && "is-speaking"), "aria-label": label, style: { "--size": `${size}px` } as CSSProperties };
  const inside = (
    <span ref={eyes} style={looking ? { translate: `0 ${size * 0.14}px` } : undefined}>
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
  return (
    <button
      type="button"
      {...look}
      onClick={() => {
        setBlinks(blinks + 1);
        onClick();
      }}
    >
      {inside}
    </button>
  );
}
