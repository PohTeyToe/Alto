// The tool dock at the foot of the page: a draggable bar showing every tool or the active tool's options, plus the
// shared Done/Cancel actions and color swatch controls used inside it.
import { AiBackgroundEraserIcon, AiSparklesIcon, CommentAdd01Icon, CropIcon, DragDropVerticalIcon, EraserIcon, HighlighterIcon, ImageUpscaleIcon, SlidersHorizontalIcon } from "@hugeicons/core-free-icons";
import { radioKeys } from "alto-ui/keys";
import { ColorPicker, Icon, IconButton, Tip, useNarrow, type AnyIcon } from "alto-ui/kit";
import { keep, kept } from "alto-ui/kept";
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { INKS, type Ink } from "../shared/picture";

export const TOOLS = [
  { tool: "markup", label: "Markup", icon: HighlighterIcon },
  { tool: "comment", label: "Comment", icon: CommentAdd01Icon },
  { tool: "cut", label: "Remove BG", icon: AiBackgroundEraserIcon },
  { tool: "erase", label: "Erase", icon: EraserIcon },
  { tool: "crop", label: "Crop", icon: CropIcon },
  { tool: "resize", label: "Resize", icon: ImageUpscaleIcon },
  { tool: "adjust", label: "Adjust", icon: SlidersHorizontalIcon },
  { tool: "make", label: "Generate", icon: AiSparklesIcon },
] as const satisfies readonly { tool: string; label: string; icon: AnyIcon }[];
export type Tool = (typeof TOOLS)[number]["tool"];

type Off = { x: number; y: number };
const HOME: Off = { x: 0, y: 0 };

/** `note`: a line over the bar, for what a tool has to say. `children`: the options of the tool in hand; without one, all the tools. */
export function Dock({ tool, note, open, children, onPick }: { tool: Tool | undefined; note?: ReactNode; open: number; children?: ReactNode; onPick: (tool: Tool) => void }) {
  const narrow = useNarrow();
  const node = useRef<HTMLDivElement>(null);
  const [off, setOff] = useState<Off>(() => kept<Off>("dock") ?? HOME);
  const drag = useRef<{ x: number; y: number; from: Off } | undefined>(undefined);
  const box = useRef<{ w: number; h: number } | undefined>(undefined);

  /** Where it goes, all of it on the page. */
  const settled = ({ x, y }: Off): Off => {
    const self = node.current!;
    const room = self.offsetParent as HTMLElement | null;
    if (!room) return { x, y };
    const side = Math.max(0, (room.clientWidth - self.offsetWidth) / 2 - 8);
    return { x: Math.max(-side, Math.min(side, x)), y: Math.max(48 - self.offsetTop, Math.min(0, y)) };
  };
  useLayoutEffect(() => {
    const self = node.current!;
    const place = () => {
      const { x, y } = narrow ? HOME : settled(off);
      self.style.translate = narrow ? "" : `calc(-50% + ${x}px) ${y}px`;
    };
    place();
    addEventListener("resize", place);
    return () => removeEventListener("resize", place);
  });
  // From one tool's width to the next one's.
  useLayoutEffect(() => {
    const self = node.current!;
    const [was, now] = [box.current, { w: self.offsetWidth, h: self.offsetHeight }];
    box.current = now;
    if (!was || narrow || (was.w === now.w && was.h === now.h) || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    self.animate([{ width: `${was.w}px`, height: `${was.h}px` }, { width: `${now.w}px`, height: `${now.h}px` }], { duration: 260, easing: "cubic-bezier(0.32, 0.72, 0, 1)" });
  }, [tool, narrow]);

  const put = (to: Off) => {
    const there = settled(to);
    setOff(there);
    keep("dock", there.x || there.y ? there : undefined);
  };
  const grip = {
    onPointerDown: (e: PointerEvent<HTMLButtonElement>) => {
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = { x: e.clientX, y: e.clientY, from: settled(off) };
    },
    onPointerMove: (e: PointerEvent) => {
      const from = drag.current;
      if (from) put({ x: from.from.x + e.clientX - from.x, y: from.from.y + e.clientY - from.y });
    },
    onPointerUp: () => (drag.current = undefined),
    onPointerCancel: () => (drag.current = undefined),
    onDoubleClick: () => put(HOME),
    onKeyDown: (e: KeyboardEvent) => {
      const by = { ArrowLeft: [-16, 0], ArrowRight: [16, 0], ArrowUp: [0, -16], ArrowDown: [0, 16] }[e.key];
      if (!by) return;
      e.preventDefault();
      put({ x: off.x + by[0]!, y: off.y + by[1]! });
    },
  };

  return (
    <div ref={node} className="dock" data-tool={tool} role="toolbar" aria-label={tool ? TOOLS.find((one) => one.tool === tool)!.label : "Tools"}>
      {note && (
        <p className="dock-note" role="status">
          {note}
        </p>
      )}
      <div className="dock-in" key={tool ?? "all"}>
        {!narrow && <IconButton icon={DragDropVerticalIcon} label="Move the tools" side="top" className="dock-grip" {...grip} />}
        {children ??
          TOOLS.map(({ tool, label, icon }) =>
            narrow ? (
              <IconButton key={tool} icon={icon} label={label} side="top" size={18} onClick={() => onPick(tool)} />
            ) : (
              <button key={tool} type="button" className="tb" onClick={() => onPick(tool)}>
                <Icon name={icon} size={16} />
                {label}
                {tool === "comment" && open > 0 && <span className="count">{open}</span>}
              </button>
            ),
          )}
      </div>
    </div>
  );
}

export const Done = ({ onDone, onCancel, busy }: { onDone: () => void; onCancel?: () => void; busy?: boolean }) => (
  <span className="dock-done">
    {onCancel && (
      <button type="button" className="tb" onClick={onCancel}>
        Cancel
      </button>
    )}
    <button type="button" className="solid-btn" disabled={busy} onClick={onDone}>
      Done
    </button>
  </span>
);

export const inkName = (color: string) => {
  const ink = Object.entries(INKS).find(([, hex]) => hex === color)?.[0];
  return ink ? ink[0]!.toUpperCase() + ink.slice(1) : color;
};

/** Colors to choose one of, as dots, and any other in the field under them. */
export function Colors({ label, value, none, onChange }: { label: string; value: string | null; none?: boolean; onChange: (color: string | null) => void }) {
  const options: (string | null)[] = [...(none ? [null] : []), ...(Object.keys(INKS) as Ink[]).map((ink) => INKS[ink])];
  const stop = options.includes(value) ? value : options[0];
  return (
    <>
      <div className="inks" role="radiogroup" aria-label={label} onKeyDown={(e) => radioKeys(e, (i) => onChange(options[i]!))}>
        {options.map((color) => {
          const name = color === null ? "None" : inkName(color);
          return (
            <Tip key={name} label={name}>
              <button type="button" role="radio" tabIndex={color === stop ? 0 : -1} aria-checked={color === value} aria-label={name} onMouseDown={(e) => e.preventDefault()} onClick={() => onChange(color)}>
                <span data-none={color === null || undefined} style={color ? { background: color } : undefined} />
              </button>
            </Tip>
          );
        })}
      </div>
      <ColorPicker label={label} value={value ?? "#ffffff"} onChange={onChange} />
    </>
  );
}

export const Dot = ({ color }: { color: string | null }) => <span className="ink-dot" data-none={color === null || undefined} style={color ? { background: color } : undefined} />;
