import { Slider, SliderControl, SliderIndicator, SliderThumb, SliderTrack } from "@ui-sdk/react/slider";
import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { cx } from "./cx";
import "./scrubber.css";

type Value = number | [number, number];
const same = (a: Value, b: Value) => String(a) === String(b);

/**
 * A number, or two for a range, to drag along a track that has its name and value in it. `format`: how a value reads.
 * `onEnd`: every press on it by a finger or a mouse, and every key that moves it, has exactly one, whatever became of it. `done`: there is a new
 * value to keep. Not `done`, the value is what it was before the press: it was let go there, Escape was pressed, the browser
 * took the touch away to scroll or zoom, or the slider was disabled or went from the page in the middle. A second finger is
 * no press of its own. What an app shows for the time of a drag goes at the end, done or not.
 * `ticks`: a mark at each step. `bare`: only the track, where the words beside it name it. `vertical`: it goes up, its name under it.
 */
export function Scrubber<V extends Value>({ label, value, onChange, onEnd, min = 0, max = 100, step = 1, format = String, ticks, bare, vertical, disabled }: { label: string; value: V; onChange: (value: V) => void; onEnd?: (value: V, done: boolean) => void; min?: number; max?: number; step?: number; format?: (value: number) => string; ticks?: boolean; bare?: boolean; vertical?: boolean; disabled?: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  /**
   * The press under way: the value `from` before it, and `now`. A finger's press sets the slider at once, but it may go on
   * to scroll the page: until it moves along the slider or lifts, what it set waits (`held`, and `now` isn't told yet).
   * `id`: the pointer's, none for a key's.
   */
  const press = useRef<{ id?: number; x: number; y: number; from: V; now: V; held: boolean; off?: () => void }>(undefined);
  /** The press was ended here while the slider still has its last word to say about it. */
  const deaf = useRef(false);
  /** A key is down on it. */
  const key = useRef(false);
  const told = useRef({ onChange, onEnd });
  told.current = { onChange, onEnd };
  const range = typeof value !== "number";
  const values: number[] = typeof value === "number" ? [value] : value;
  /** The one end of a press: `kept`, it was let go; else the value goes back. */
  const end = (kept: boolean) => {
    const p = press.current;
    if (!p) return;
    press.current = undefined;
    p.off?.();
    const to = kept ? p.now : p.from;
    // What the app was told last: a held press hasn't told it anything.
    if (!same(to, p.held ? p.from : p.now)) told.current.onChange(to);
    told.current.onEnd?.(to, !same(to, p.from));
  };
  /** Follows a pointer to its end: on the window, where the slider, listening on the document, has set the last value before. */
  const follow = (id: number) => {
    const up = (e: PointerEvent) => e.pointerId === id && end(e.type === "pointerup");
    // A button let go outside the window isn't always heard of: the mouse comes back without it.
    const back = (e: PointerEvent) => e.pointerId === id && e.pointerType === "mouse" && e.buttons === 0 && end(true);
    // Another window or app came to the front: the slider lets go where it is.
    const away = () => void setTimeout(() => press.current?.id === id && end(true));
    addEventListener("pointerup", up);
    addEventListener("pointercancel", up);
    addEventListener("pointermove", back);
    addEventListener("blur", away);
    return () => {
      removeEventListener("pointerup", up);
      removeEventListener("pointercancel", up);
      removeEventListener("pointermove", back);
      removeEventListener("blur", away);
    };
  };
  /** The end of a key's press, or a screen reader's; a pointer's is its own. */
  const letGoKey = () => {
    key.current = false;
    if (press.current?.id === undefined) end(true);
  };
  const giveUp = () => {
    if (!press.current) return;
    deaf.current = true;
    setTimeout(() => (deaf.current = false));
    end(false);
  };
  useEffect(() => void (disabled && giveUp()), [disabled]);
  useEffect(() => () => end(false), []);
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
        if (deaf.current) return;
        press.current ??= { x: 0, y: 0, from: value, now: value, held: false };
        press.current.now = to as V;
        if (!press.current.held) onChange(to as V);
        // A screen reader moves it with neither a pointer nor a key: each step is a press.
        if (press.current.id === undefined && !key.current) setTimeout(() => letGoKey());
      }}
      onKeyDownCapture={(e) => {
        key.current = true;
        if (e.key === "Escape" && press.current?.id !== undefined) giveUp();
      }}
      onKeyUp={() => letGoKey()}
      onBlur={() => letGoKey()}
      min={min}
      max={max}
      step={step}
      format={format}
      orientation={vertical ? "vertical" : "horizontal"}
      thumbAlignment="edge"
      disabled={disabled}
      aria-label={range ? label : undefined}
      onPointerDownCapture={(e) => {
        if (!e.isPrimary || e.button !== 0 || disabled) return;
        end(true);
        press.current = { id: e.pointerId, x: e.clientX, y: e.clientY, from: value, now: value, held: e.pointerType !== "mouse", off: follow(e.pointerId) };
      }}
      onPointerMove={(e) => {
        const p = press.current;
        if (p?.id !== e.pointerId || !p.held) return;
        const [x, y] = [Math.abs(e.clientX - p.x), Math.abs(e.clientY - p.y)];
        if (vertical ? y < 4 || y < x : x < 4 || x < y) return;
        p.held = false;
        if (!same(p.now, p.from)) onChange(p.now);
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
