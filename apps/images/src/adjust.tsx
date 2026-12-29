// Color adjustment options in the dock: preset looks with small live previews and light/contrast/color/warmth scrubbers.
import { radioKeys } from "alto-ui/keys";
import { Scrubber } from "alto-ui/kit";
import { useEffect, useMemo, useRef } from "react";
import { natural, PLAIN_COLOR, type Color, type Look, type Size } from "../shared/picture";
import { Done } from "./dock";
import type { Shown } from "./picture";
import { canvasOf, compose, type Painted } from "./render";

const LOOKS: { name: string; color: Color }[] = [
  { name: "Original", color: PLAIN_COLOR },
  { name: "Vivid", color: { light: 4, contrast: 18, color: 40, warmth: 4 } },
  { name: "Warm", color: { light: 4, contrast: 4, color: 8, warmth: 45 } },
  { name: "Cool", color: { light: 0, contrast: 6, color: -6, warmth: -45 } },
  { name: "Fade", color: { light: 20, contrast: -34, color: -20, warmth: 10 } },
  { name: "Mono", color: { light: 0, contrast: 14, color: -100, warmth: 0 } },
];
const same = (a: Color, b: Color) => a.light === b.light && a.contrast === b.contrast && a.color === b.color && a.warmth === b.warmth;
const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

export function AdjustOptions({ shown, look, onColor, onDone, onCancel }: { shown: Shown; look: Look; onColor: (color: Color) => void; onDone: () => void; onCancel: () => void }) {
  const { color } = look;
  const { painted, full } = shown;
  /** The picture small, once, for all six. */
  const small = useMemo((): Painted => {
    const by = Math.min(1, 240 / Math.max(full.w, full.h));
    const [canvas, ctx] = canvasOf({ w: Math.max(1, Math.round(full.w * by)), h: Math.max(1, Math.round(full.h * by)) });
    ctx.drawImage(painted.picture, 0, 0, canvas.width, canvas.height);
    return { picture: canvas, key: `${painted.key}|small` };
  }, [painted, full]);
  return (
    <div className="adjust">
      <div className="looks" role="radiogroup" aria-label="Looks" onKeyDown={(e) => radioKeys(e, (i) => onColor(LOOKS[i]!.color))}>
        {LOOKS.map((one, i) => {
          const on = same(one.color, color);
          return (
            <button key={one.name} type="button" role="radio" aria-checked={on} tabIndex={on || (i === 0 && !LOOKS.some((other) => same(other.color, color))) ? 0 : -1} onClick={() => onColor(one.color)}>
              <Small painted={small} look={{ ...look, size: null, color: one.color }} full={full} />
              <span>{one.name}</span>
            </button>
          );
        })}
      </div>
      <div className="tones">
        <Scrubber label="Light" min={-100} value={color.light} format={signed} onChange={(light) => onColor({ ...color, light })} />
        <Scrubber label="Contrast" min={-100} value={color.contrast} format={signed} onChange={(contrast) => onColor({ ...color, contrast })} />
        <Scrubber label="Color" min={-100} value={color.color} format={signed} onChange={(strength) => onColor({ ...color, color: strength })} />
        <Scrubber label="Warmth" min={-100} value={color.warmth} format={signed} onChange={(warmth) => onColor({ ...color, warmth })} />
      </div>
      <Done onDone={onDone} onCancel={onCancel} />
    </div>
  );
}

function Small({ painted, look, full }: { painted: Painted; look: Look; full: Size }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const asked = JSON.stringify(look);
  useEffect(() => {
    const is = natural(look, full);
    compose(canvas.current!, painted, look, full, Math.min(1, 120 / Math.min(is.w, is.h)));
  }, [painted, asked, full]);
  return <canvas ref={canvas} aria-hidden />;
}
