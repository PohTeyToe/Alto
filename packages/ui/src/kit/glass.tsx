import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { cx } from "./cx";

// Only Chromium bends what is behind an element. Safari takes the filter and draws nothing, so it isn't given it.
export const BENDS = "userAgentData" in (globalThis.navigator ?? {});

/** What the glass bends: how far each point's picture comes from, across in red and down in blue. Gray, the middle, stays where it is. */
export function glassMap(width: number, height: number, radius: number) {
  const edge = Math.min(width, height) * 0.06;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}"><defs><linearGradient id="r" x1="1" x2="0"><stop stop-color="#000"/><stop offset="1" stop-color="red"/></linearGradient><linearGradient id="b" x2="0" y2="1"><stop stop-color="#000"/><stop offset="1" stop-color="blue"/></linearGradient></defs><path d="M0 0h${width}v${height}H0z"/><rect width="${width}" height="${height}" rx="${radius}" fill="url(#r)"/><rect width="${width}" height="${height}" rx="${radius}" fill="url(#b)" style="mix-blend-mode:difference"/><rect x="${edge}" y="${edge}" width="${width - edge * 2}" height="${height - edge * 2}" rx="${radius}" fill="#808080" fill-opacity=".93" style="filter:blur(8px)"/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

/** A piece of glass that floats over what scrolls: it blurs it, catches light at its edge, and in Chrome bends it there. For what steers an app, never for what is in it (but for a `QuoteCard`), and never on more glass. `live`: it is pressed, so light follows the pointer over it. `frosted`: it is large or has text to read, so less shows through. */
export function Glass({ live, frosted, className, style, children }: { live?: boolean; frosted?: boolean; className?: string; style?: CSSProperties; children: ReactNode }) {
  const id = `glass${useId().replace(/\W/g, "")}`;
  const node = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ width: number; height: number; radius: number }>();
  useLayoutEffect(() => {
    if (!BENDS || frosted) return;
    const self = node.current!;
    const measure = () => {
      const [width, height] = [self.offsetWidth, self.offsetHeight];
      if (width && height) setSize({ width, height, radius: Math.min(parseFloat(getComputedStyle(self).borderTopLeftRadius) || 0, height / 2) });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(self);
    return () => observer.disconnect();
  }, [frosted]);
  const light = (e: PointerEvent<HTMLElement>) => {
    const self = e.currentTarget;
    const box = self.getBoundingClientRect();
    self.style.setProperty("--light-x", `${e.clientX - box.left}px`);
    self.style.setProperty("--light-y", `${e.clientY - box.top}px`);
  };
  return (
    <div ref={node} className={cx("glass", live && "is-live", frosted && "is-frosted", className)} style={style} onPointerMove={live ? light : undefined}>
      {size && (
        <svg className="glass-map" aria-hidden>
          <filter id={id} x="0" y="0" width="1" height="1" colorInterpolationFilters="sRGB">
            <feImage href={glassMap(size.width, size.height, size.radius)} width={size.width} height={size.height} preserveAspectRatio="none" result="map" />
            <feDisplacementMap in="SourceGraphic" in2="map" scale={-64} xChannelSelector="R" yChannelSelector="B" />
          </filter>
        </svg>
      )}
      <span className="glass-pane" style={size && { backdropFilter: `blur(2px) url(#${id}) blur(1px) saturate(1.6)` }} aria-hidden />
      {children}
    </div>
  );
}
