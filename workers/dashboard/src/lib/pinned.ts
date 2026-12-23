// The files the person pinned: they stand in the sidebar's Pinned, over Recents (components/NavSidebar.tsx), and a
// start page's card says so (start/StartPane.tsx). Kept on this device, as how Recents shows is: each file by its key
// (lib/files.ts HomeFile.key), the newest pin last.
import { useSyncExternalStore } from "react";

const KEY = "alto:pinned";
const listeners = new Set<() => void>();
let pinned: readonly string[] | undefined;

function read(): readonly string[] {
  if (pinned) return pinned;
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    pinned = Array.isArray(kept) ? kept.filter((k): k is string => typeof k === "string") : [];
  } catch {
    pinned = [];
  }
  return pinned;
}

function subscribe(fn: () => void): () => void {
  // Another window's pin shows here too.
  const onStorage = (e: StorageEvent) => {
    if (e.key !== KEY) return;
    pinned = undefined;
    fn();
  };
  listeners.add(fn);
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(fn);
    window.removeEventListener("storage", onStorage);
  };
}

/** The pinned files' keys, in the order they were pinned. */
export const usePinned = (): readonly string[] => useSyncExternalStore(subscribe, read);

/** Pins the file with this key, or takes its pin off. */
export const setPinned = (key: string, on: boolean) => keep([...read().filter((k) => k !== key), ...(on ? [key] : [])]);

/** A file's key changed, as it moved to a host (live-files.ts moveLiveFileTo): its pin is that key's now, in its place. */
export function movePin(from: string, to: string) {
  if (read().includes(from)) keep(read().map((k) => (k === from ? to : k)));
}

function keep(now: readonly string[]) {
  pinned = now;
  try {
    localStorage.setItem(KEY, JSON.stringify(pinned));
  } catch {
    // Kept for this visit only.
  }
  for (const fn of listeners) fn();
}
