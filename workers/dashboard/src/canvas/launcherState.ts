import { useSyncExternalStore } from "react";

interface Point {
  x: number;
  y: number;
}

let open = false;
/** How the next new window is placed (world coordinates), and until when. */
let placement: { at?: Point; draw: boolean; until: number } | undefined;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** Opens the launcher; what it opens is drawn on the canvas. */
export function openLauncher() {
  placement = { draw: true, until: Date.now() + 60_000 };
  open = true;
  emit();
}

export function closeLauncher() {
  if (!open) return;
  open = false;
  // The pick's tab is placed right after; anything later goes the usual way.
  if (placement) placement.until = Math.min(placement.until, Date.now() + 1500);
  emit();
}

/** The next new window (opened right now, not from the launcher) centres on `at`. */
export function placeNextWindow(at: Point) {
  placement = { at, draw: false, until: Date.now() + 1500 };
}

/** The next new window (opened right now) is drawn on the canvas (App Store's Open). */
export function drawNextWindow() {
  placement = { draw: true, until: Date.now() + 1500 };
}

/** How a new window should be placed, once. */
export function takePlacement(): { at?: Point; draw: boolean } | undefined {
  const p = placement;
  placement = undefined;
  return p && p.until > Date.now() ? p : undefined;
}

export const useLauncherOpen = () =>
  useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => open,
    () => open,
  );
