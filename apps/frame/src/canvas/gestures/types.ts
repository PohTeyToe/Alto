import type { Matrix } from "../../../shared/model/geometry";
import type { Doc, LineNode, NodeType, Op, SceneNode } from "../../../shared/model/types";
import { SNAP_THRESHOLD_PX } from "../../model/snapping";
import { screenToWorld, type Rect, type Vec, type Viewport } from "../../../../shared/viewport";
import type { Editor, EditorState } from "../../state/editor";
import type { HandleId, SelectionFrame } from "../handles";

/** Screen px: click tolerance around thin shapes, movement before a press becomes a drag, pen close radius. */
export const HIT_TOLERANCE_PX = 4;
export const DRAG_THRESHOLD_PX = 3;
export const PEN_CLOSE_PX = 8;
export const DOUBLE_CLICK_MS = 400;
/** Shift snaps rotation to 15° steps and lines and pen segments to 45°. */
export const ROTATE_STEP = 15;
export const ANGLE_STEP = 45;
/** Size of a shape made by clicking without dragging. */
export const CLICK_SIZE = 100;
/** Zoom per wheel pixel with Ctrl/Cmd held or a trackpad pinch. */
export const WHEEL_ZOOM_SPEED = 0.01;

export type DrawType = Exclude<NodeType, "path" | "text" | "group">;

export type Gesture =
  | { kind: "pan"; startScreen: Vec; startViewport: Viewport }
  | { kind: "pinch"; startDistance: number; startMid: Vec; startViewport: Viewport }
  | { kind: "marquee"; startWorld: Vec; base: string[]; selectionBefore: string[] }
  | { kind: "move"; selectionBefore: string[]; startScreen: Vec; startWorld: Vec; startDoc: Doc; ids: string[]; clickedId: string; bounds: Rect; targets: Rect[]; moved: boolean; ops: Op[]; drop: string | null }
  | { kind: "resize"; handle: HandleId; frame: SelectionFrame; ids: string[]; startDoc: Doc; targets: Rect[]; ops: Op[] }
  | { kind: "line-end"; end: "start" | "end"; node: LineNode; startDoc: Doc; ops: Op[] }
  | { kind: "rotate"; pivot: Vec; startAngle: number; baseRotation: number; ids: string[]; startDoc: Doc; ops: Op[] }
  | { kind: "draw"; type: DrawType; startScreen: Vec; startWorld: Vec; toParent: Matrix; node: SceneNode; startDoc: Doc; moved: boolean }
  | { kind: "text"; world: Vec; parentId: string | null }
  | { kind: "pen-handle"; anchor: Vec; startScreen: Vec; penBefore: EditorState["pen"] }
  /** On the path's first point: the path closes when the pointer lifts, so a pinch that begins here saves nothing. */
  | { kind: "pen-close" }
  /**
   * A press that changed the selection and moves nothing: it only holds what to put back. `opens`: a text, by its id, that
   * opens as the press ends. Opened as it begins, the browser would take the keyboard out of it again with the rest of the press.
   */
  | { kind: "select"; selectionBefore: string[]; opens?: string };

export interface GestureEvent extends UIEvent {
  scale: number;
  clientX: number;
  clientY: number;
}

export const degrees = (v: Vec) => (Math.atan2(v.y, v.x) * 180) / Math.PI;
export const distance = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y);
export const toWorld = (editor: Editor, screen: Vec) => screenToWorld(editor.getState().viewport, screen);
export const snapThreshold = (editor: Editor) => SNAP_THRESHOLD_PX / editor.getState().viewport.zoom;
