import { useSyncExternalStore } from "react";
import type { Camera, Rect } from "./geometry";

// The canvas's saved state: the camera and each window's rect and stacking
// order, by tab id ("home" is the home screen's card). In localStorage, so
// the layout comes back after a reload; camera writes are debounced.

export const HOME_ID = "home";
export const HOME_RECT: Rect = { x: 0, y: 0, w: 760, h: 820 };

export interface CanvasState {
  camera: Camera;
  windows: Record<string, Rect & { order: number }>;
}

const KEY = "appos:canvas";

function load(): CanvasState | undefined {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null") as CanvasState | null;
    if (raw && raw.camera && typeof raw.camera.z === "number" && raw.windows && typeof raw.windows === "object") {
      return raw;
    }
  } catch {
    // Garbage or blocked storage: start fresh.
  }
  return undefined;
}

const saved = typeof localStorage === "undefined" ? undefined : load();
/** True when there was no saved layout: the canvas fits Home on first show. */
export const freshCanvas = !saved;

let state: CanvasState = saved ?? {
  camera: { x: 40, y: 40, z: 1 },
  windows: { [HOME_ID]: { ...HOME_RECT, order: 0 } },
};
if (!state.windows[HOME_ID]) state.windows[HOME_ID] = { ...HOME_RECT, order: 0 };

const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined;

function persist() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch {
      // Not persisted.
    }
  }, 150);
}

function set(next: CanvasState) {
  state = next;
  persist();
  for (const l of listeners) l();
}

export function getCanvas(): CanvasState {
  return state;
}

export function useCanvas(): CanvasState {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => state,
    () => state,
  );
}

export function setCamera(camera: Camera) {
  set({ ...state, camera });
}

export function setWindowRect(id: string, rect: Rect) {
  const prev = state.windows[id];
  set({ ...state, windows: { ...state.windows, [id]: { ...rect, order: prev?.order ?? topOrder() + 1 } } });
}

function topOrder() {
  return Math.max(0, ...Object.values(state.windows).map((w) => w.order));
}

/** Brings a window to the front. */
export function raiseWindow(id: string) {
  const w = state.windows[id];
  if (!w) return;
  const top = topOrder();
  if (w.order === top && Object.values(state.windows).filter((o) => o.order === top).length === 1) return;
  set({ ...state, windows: { ...state.windows, [id]: { ...w, order: top + 1 } } });
}

/** Window `from` is window `to` now, where it was (a start page became a file); `to` keeps its own when it has one. */
export function moveWindow(from: string, to: string) {
  const w = state.windows[from];
  if (!w || state.windows[to]) return;
  const windows = { ...state.windows, [to]: w };
  delete windows[from];
  set({ ...state, windows });
}

/** Forgets windows whose tabs closed (Home stays). */
export function pruneWindows(open: string[]) {
  const keep = new Set([HOME_ID, ...open]);
  const ids = Object.keys(state.windows);
  if (ids.every((id) => keep.has(id))) return;
  set({ ...state, windows: Object.fromEntries(Object.entries(state.windows).filter(([id]) => keep.has(id))) });
}

/** Flushes the debounced write now (tests, page hide). */
export function flushCanvas() {
  if (timer === undefined) return;
  clearTimeout(timer);
  timer = undefined;
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // Not persisted.
  }
}

if (typeof window !== "undefined") window.addEventListener("pagehide", flushCanvas);
