import { zoomAround, type Vec } from "../../../../shared/viewport";
import type { Editor } from "../../state/editor";
import { distance, WHEEL_ZOOM_SPEED, type Gesture, type GestureEvent } from "./types";

export function startPinch(editor: Editor, touches: ReadonlyMap<number, Vec>): Extract<Gesture, { kind: "pinch" }> {
  const [a, b] = [...touches.values()] as [Vec, Vec];
  return { kind: "pinch", startDistance: distance(a, b), startMid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, startViewport: editor.getState().viewport };
}

export function updatePan(editor: Editor, g: Extract<Gesture, { kind: "pan" }>, screen: Vec) {
  editor.setViewport({ ...g.startViewport, x: g.startViewport.x + screen.x - g.startScreen.x, y: g.startViewport.y + screen.y - g.startScreen.y });
}

export function updatePinch(editor: Editor, g: Extract<Gesture, { kind: "pinch" }>, touches: ReadonlyMap<number, Vec>) {
  const [a, b] = [...touches.values()] as [Vec, Vec];
  if (!a || !b) return;
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const shifted = { ...g.startViewport, x: g.startViewport.x + mid.x - g.startMid.x, y: g.startViewport.y + mid.y - g.startMid.y };
  editor.setViewport(zoomAround(shifted, mid, (g.startViewport.zoom * distance(a, b)) / Math.max(1, g.startDistance)));
}

export function handleWheel(editor: Editor, el: HTMLDivElement, e: WheelEvent, screen: Vec) {
  e.preventDefault();
  const scale = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? el.clientHeight : 1;
  const v = editor.getState().viewport;
  if (e.ctrlKey || e.metaKey) {
    const dy = Math.max(-50, Math.min(50, e.deltaY * scale));
    editor.setViewport(zoomAround(v, screen, v.zoom * Math.exp(-dy * WHEEL_ZOOM_SPEED)));
    return;
  }
  editor.setViewport({ ...v, x: v.x - e.deltaX * scale, y: v.y - e.deltaY * scale });
}

export function handleGestureChange(editor: Editor, startZoom: number, e: GestureEvent, screen: Vec) {
  editor.setViewport(zoomAround(editor.getState().viewport, screen, startZoom * e.scale));
}
