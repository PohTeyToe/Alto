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
export function setPinned(key: string, on: boolean) {
  pinned = [...read().filter((k) => k !== key), ...(on ? [key] : [])];
  try {
    localStorage.setItem(KEY, JSON.stringify(pinned));
  } catch {
    // Kept for this visit only.
  }
  for (const fn of listeners) fn();
}
