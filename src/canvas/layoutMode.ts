import { useSyncExternalStore } from "react";

// Which window manager the shell uses: app tabs (the default) or the canvas,
// where every open app is a window on a zoomable plane. Kept per browser.

export type LayoutMode = "tabs" | "canvas";
const KEY = "appos:layout";

function load(): LayoutMode {
  try {
    return localStorage.getItem(KEY) === "canvas" ? "canvas" : "tabs";
  } catch {
    return "tabs";
  }
}

let mode: LayoutMode = typeof localStorage === "undefined" ? "tabs" : load();
const listeners = new Set<() => void>();

export function getLayoutMode(): LayoutMode {
  return mode;
}

export function setLayoutMode(next: LayoutMode) {
  if (next === mode) return;
  mode = next;
  try {
    localStorage.setItem(KEY, next);
  } catch {
    // Not remembered; still switches for this page.
  }
  for (const l of listeners) l();
}

export function useLayoutMode(): LayoutMode {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => mode,
    () => mode,
  );
}
