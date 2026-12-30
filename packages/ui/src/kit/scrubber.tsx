import { Slider, SliderControl, SliderIndicator, SliderThumb, SliderTrack } from "@ui-sdk/react/slider";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { cx } from "./cx";
import "./scrubber.css";

type Value = number | [number, number];

/**
 * A number, or two for a range, to drag along a track that has its name and value in it. `format`: how a value reads.
 * `onEnd`: every change ends with one, a drag, a tap or a key: `done`, to save it, or not, when the browser took the touch
 * away to scroll and the value is what it was; whatever was shown for the drag goes on either. `ticks`: a mark at each step. `bare`: only the track, where the words beside it name it. `vertical`: it goes up, its name under it.
 */
export function Scrubber<V extends Value>({ label, value, onChange, onEnd, min = 0, max = 100, step = 1, format = String, ticks, bare, vertical, disabled }: { label: string; value: V; onChange: (value: V) => void; onEnd?: (value: V, done: boolean) => void; min?: number; max?: number; step?: number; format?: (value: number) => string; ticks?: boolean; bare?: boolean; vertical?: boolean; disabled?: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  /**
   * A finger on the slider, and the value as it came down (`from`). It may go on to scroll the page: the browser then
   * takes the touch away, and the value is `from` again, with nothing done. Until the finger moves along the slider or
   * lifts, what its press set waits (`held`, `to`). `over`: the press has been answered here, whatever the slider still says.
   */
  const press = useRef<{ id: number; x: number; y: number; from: V; held: boolean; to?: V; changed?: boolean }>(undefined);
  const over = useRef(false);
  const range = typeof value !== "number";
  const values: number[] = typeof value === "number" ? [value] : value;
  /** Ends the finger's press; its answer is the press as it was. */
  const lift = (id: number) => {
    const p = press.current;
    if (p?.id !== id) return undefined;
    press.current = undefined;
    return p;
  };
  const answered = () => {
    over.current = true;
    setTimeout(() => (over.current = false), 100);
  };
  // A handle that comes to the words gives way to them.
  useLayoutEffect(() => {
    if (bare || vertical) return;
    const place = () => {
      const [name, reading] = [...root.current!.querySelectorAll(".scrubber-words > span")].map((word) => word.getBoundingClientRect());
      for (const thumb of root.current!.querySelectorAll(".scrubber-thumb")) {
        const box = thumb.getBoundingClientRect();
        const over = [name!, reading!].some((word) => box.right > word.left - 4 && box.left < word.right + 4);
        thumb.classList.toggle("is-under", over);
      }
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(root.current!);
    return () => observer.disconnect();
  });
  return (
    <Slider
      ref={root}
      className={cx("scrubber", range && "is-range", bare && "is-bare", vertical && "is-vertical")}
      value={value as number | number[]}
      onValueChange={(to) => {
        const p = press.current;
        if (p?.held) p.to = to as V;
        else if (!over.current) {
          if (p) p.changed = true;
          onChange(to as V);
        }
      }}
      onValueCommit={(to) => press.current?.held || over.current || onEnd?.(to as V, true)}
      min={min}
      max={max}
      step={step}
      format={format}
      orientation={vertical ? "vertical" : "horizontal"}
      thumbAlignment="edge"
      disabled={disabled}
      aria-label={range ? label : undefined}
      onPointerDownCapture={(e) => {
        if (!e.isPrimary) return;
        over.current = false;
        press.current = e.pointerType === "mouse" || disabled ? undefined : { id: e.pointerId, x: e.clientX, y: e.clientY, from: value, held: true };
      }}
      onPointerMove={(e) => {
        const p = press.current;
        if (p?.id !== e.pointerId || !p.held) return;
        const [x, y] = [Math.abs(e.clientX - p.x), Math.abs(e.clientY - p.y)];
        if (vertical ? y < 4 || y < x : x < 4 || x < y) return;
        p.held = false;
        if (p.to === undefined) return;
        p.changed = true;
        onChange(p.to);
      }}
      onPointerUp={(e) => {
        // A drag the slider ends itself, right after this.
        const p = lift(e.pointerId);
        if (!p?.held) return;
        answered();
        if (p.to === undefined) return;
        onChange(p.to);
        onEnd?.(p.to, true);
      }}
      onPointerCancel={(e) => {
        const p = lift(e.pointerId);
        if (!p) return;
        answered();
        if (!p.changed) return;
        onChange(p.from);
        onEnd?.(p.from, false);
      }}
    >
      <SliderControl className="scrubber-control">
        <SliderTrack className="scrubber-track">
          <SliderIndicator className="scrubber-fill" />
          {ticks && (
            <span className="scrubber-ticks" aria-hidden>
              {Array.from({ length: Math.round((max - min) / step) + 1 }, (_, i) => (
                <i key={i} />
              ))}
            </span>
          )}
          {values.map((_, i) => (
            <SliderThumb key={i} index={i} className="scrubber-thumb" aria-label={range ? `${label}, ${i ? "to" : "from"}` : label} />
          ))}
        </SliderTrack>
        {!bare && (
          <span className="scrubber-words" aria-hidden>
            {!vertical && <span>{label}</span>}
            <span>{values.map(format).join(" – ")}</span>
          </span>
        )}
      </SliderControl>
      {vertical && !bare && (
        <span className="scrubber-name" aria-hidden>
          {label}
        </span>
      )}
    </Slider>
  );
}

/** Several scrubbers that belong together, one on the other. */
export function ScrubberStack({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="scrubbers" role="group" aria-label={label}>
      {children}
    </div>
  );
}
