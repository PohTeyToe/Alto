// How Home shows its apps, picked in the header's View menu (components/HeaderMenus.tsx) as aiellie.apps' Apps has it
// (apps/apps/src/apps.tsx View): as icons on the desktop or as a list; or, instead, any of three sets together, as
// icons: the library (all of the person's, the dock's too), the App Store's, for its members, and Developer's (the
// repository's apps the store doesn't list yet, and the person's drafts); their order; and their icons' size. Kept per browser, as the theme is (theme.ts).
import { useSyncExternalStore } from "react";

export const HOME_SETS = ["library", "store", "developer"] as const;
export type HomeSet = (typeof HOME_SETS)[number];
/** `sets`: the sets shown, which take Home over while there are any. */
export type HomeView = { show: "grid" | "list"; sets: HomeSet[]; sort: "manual" | "name"; size: "small" | "medium" | "large" };

const KEY = "alto:home-view";
const listeners = new Set<() => void>();

function kept(): HomeView {
  let was: Partial<Record<keyof HomeView, unknown>> = {};
  try {
    was = JSON.parse(localStorage.getItem(KEY) ?? "{}") ?? {};
  } catch {
    // Unreadable, or no storage: as Home starts.
  }
  return { show: was.show === "list" ? "list" : "grid", sets: HOME_SETS.filter((set) => Array.isArray(was.sets) && was.sets.includes(set)), sort: was.sort === "name" ? "name" : "manual", size: was.size === "small" || was.size === "large" ? was.size : "medium" };
}

let view = kept();

export function setHomeView(next: Partial<HomeView>) {
  view = { ...view, ...next };
  try {
    localStorage.setItem(KEY, JSON.stringify(view));
  } catch {
    // It holds for this page.
  }
  for (const tell of listeners) tell();
}

export const useHomeView = () =>
  useSyncExternalStore(
    (tell) => (listeners.add(tell), () => void listeners.delete(tell)),
    () => view,
  );
