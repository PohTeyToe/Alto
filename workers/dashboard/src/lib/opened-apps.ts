// When each app was first opened as an app (lib/files.ts openApp: from Home, the dock, Search, the App Store), so the
// sidebar's Recents has it (components/NavSidebar.tsx). A file's own opening is its live file's (openedAt). Kept on
// this device, by the app's id here. The first time only: Recents doesn't move a row because it was opened again.
import { useSyncExternalStore } from "react";

const KEY = "alto:opened-apps";
const listeners = new Set<() => void>();
let opened: Readonly<Record<string, number>> | undefined;

function read(): Readonly<Record<string, number>> {
  if (opened) return opened;
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    opened = kept && typeof kept === "object" && !Array.isArray(kept) ? Object.fromEntries(Object.entries(kept).filter((e): e is [string, number] => typeof e[1] === "number")) : {};
  } catch {
    opened = {};
  }
  return opened;
}

function subscribe(fn: () => void): () => void {
  // Another window's open shows here too.
  const onStorage = (e: StorageEvent) => {
    if (e.key !== KEY) return;
    opened = undefined;
    fn();
  };
  listeners.add(fn);
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(fn);
    window.removeEventListener("storage", onStorage);
  };
}

/** When each app was first opened, by its id. */
export const useOpenedApps = (): Readonly<Record<string, number>> => useSyncExternalStore(subscribe, read);

/** The app was opened now: kept if it is its first time. */
export function noteAppOpened(appId: string) {
  if (read()[appId]) return;
  opened = { ...read(), [appId]: Date.now() };
  try {
    localStorage.setItem(KEY, JSON.stringify(opened));
  } catch {
    // Kept for this visit only.
  }
  for (const fn of listeners) fn();
}
