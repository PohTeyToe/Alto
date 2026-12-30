// Pixels: a small picture, square by square.
import { Delete02Icon, Download04Icon, EraserIcon, PaintBucketIcon, PencilIcon, Undo02Icon } from "@hugeicons/core-free-icons";
import { IconButton } from "alto-ui/kit/icon-button";
import { Segments } from "alto-ui/kit/selection";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { COLORS, HIGH, house, WIDE } from "./pixels-picture";
import "./pixels.css";

type Tool = "draw" | "fill" | "erase";
const EMPTY = ".".repeat(WIDE * HIGH);

export default function Pixels() {
  // The whole picture is a string: a letter for each square.
  const [file, save] = useState(house());
  const [tool, setTool] = useState<Tool>("draw");
  const [color, setColor] = useState("c");
  const [before, setBefore] = useState<string[]>([]);
  const canvas = useRef<HTMLCanvasElement>(null);
  const last = useRef<[number, number]>(undefined);

  useEffect(() => paint(canvas.current!, file, 1), [file]);

  const at = (e: PointerEvent): [number, number] => {
    const box = canvas.current!.getBoundingClientRect();
    return [Math.floor(((e.clientX - box.left) / box.width) * WIDE), Math.floor(((e.clientY - box.top) / box.height) * HIGH)];
  };
  const change = (next: string) => {
    setBefore([...before.slice(-49), file]);
    save(next);
  };
  const press = (e: PointerEvent) => {
    if (e.button) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const [x, y] = at(e);
    if (tool === "fill") return change(fill(file, x, y, color));
    last.current = [x, y];
    change(line(file, [x, y], [x, y], tool === "erase" ? "." : color));
  };
  const drag = (e: PointerEvent) => {
    if (!last.current) return;
    const to = at(e);
    const from = last.current;
    last.current = to;
    save((was) => line(was, from, to, tool === "erase" ? "." : color));
  };
  const undo = () => {
    save(before.at(-1)!);
    setBefore(before.slice(0, -1));
  };
  const download = () => {
    const big = document.createElement("canvas");
    paint(big, file, 32);
    big.toBlob((blob) => {
      const link = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob!), download: "Little house.png" });
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    });
  };

  return (
    <div className="pixels">
      <canvas ref={canvas} aria-label="The picture" onPointerDown={press} onPointerMove={drag} onPointerUp={() => (last.current = undefined)} onPointerCancel={() => (last.current = undefined)} />
      <footer>
        <div className="pixels-tools">
          <Segments
            label="Tool"
            value={tool}
            options={[
              { value: "draw", label: "Draw", icon: PencilIcon },
              { value: "fill", label: "Fill", icon: PaintBucketIcon },
              { value: "erase", label: "Erase", icon: EraserIcon },
            ]}
            onChange={setTool}
          />
        </div>
        <div className="pixels-colors" role="group" aria-label="Color">
          {Object.entries(COLORS).map(([key, { name, hex }]) => (
            <button key={key} type="button" aria-label={name} aria-pressed={color === key} style={{ background: hex }} onClick={() => (setColor(key), tool === "erase" && setTool("draw"))} />
          ))}
        </div>
        <div className="pixels-do">
          <IconButton icon={Undo02Icon} label="Undo" disabled={!before.length} onClick={undo} />
          <IconButton icon={Delete02Icon} label="Clear" onClick={() => change(EMPTY)} />
          <IconButton icon={Download04Icon} label="Save as a picture" onClick={download} />
        </div>
      </footer>
    </div>
  );
}

/** Draws the picture on a canvas, each square `size` wide. */
function paint(canvas: HTMLCanvasElement, picture: string, size: number) {
  canvas.width = WIDE * size;
  canvas.height = HIGH * size;
  const pen = canvas.getContext("2d")!;
  [...picture].forEach((key, i) => {
    if (!COLORS[key]) return;
    pen.fillStyle = COLORS[key].hex;
    pen.fillRect((i % WIDE) * size, Math.floor(i / WIDE) * size, size, size);
  });
}

/** Every square from one to another, so a quick stroke has no gaps. */
function line(picture: string, [x0, y0]: [number, number], [x1, y1]: [number, number], key: string) {
  const squares = [...picture];
  const far = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
  for (let i = 0; i <= far; i++) {
    const [x, y] = [Math.round(x0 + ((x1 - x0) * i) / far), Math.round(y0 + ((y1 - y0) * i) / far)];
    if (x >= 0 && x < WIDE && y >= 0 && y < HIGH) squares[y * WIDE + x] = key;
  }
  return squares.join("");
}

/** This square and all of its color that touch it. */
function fill(picture: string, x: number, y: number, key: string) {
  const squares = [...picture];
  const was = squares[y * WIDE + x];
  const next = was === key ? [] : [[x, y]];
  while (next.length) {
    const [x, y] = next.pop() as [number, number];
    if (x < 0 || x >= WIDE || y < 0 || y >= HIGH || squares[y * WIDE + x] !== was) continue;
    squares[y * WIDE + x] = key;
    next.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
  }
  return squares.join("");
}
