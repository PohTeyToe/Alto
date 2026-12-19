// How Home shows its apps, picked in the header (components/HeaderMenus.tsx): in its View menu, as aiellie.apps' Apps
// has it (apps/apps/src/apps.tsx View), as icons on the desktop or as a list, their order, and their icons' size; and
// by its buttons, one set as icons in Home's place: the library (all of the person's, the dock's too, and what they
// took off Home), or the App Store's, for its members. And whether Home's tips are on (the light bulb in Home's bar, components/Tips.tsx).
// Kept per browser, as the theme is (theme.ts).
import { useSyncExternalStore } from "react";

export const HOME_SETS = ["library", "store"] as const;
export type HomeSet = (typeof HOME_SETS)[number];
/** `sets`: the set shown, which takes Home over while there is one: one at a time: the library by its button in Home's bar (components/HomeNav.tsx), the store by the header's button (HeaderMenus.tsx ViewSets). `tips`: Home's tips are on. */
export type HomeView = { show: "grid" | "list"; sets: HomeSet[]; sort: "manual" | "name"; size: "small" | "medium" | "large"; tips: boolean };

const KEY = "alto:home-view";
const listeners = new Set<() => void>();

function kept(): HomeView {
  let was: Partial<Record<keyof HomeView, unknown>> = {};
  try {
    was = JSON.parse(localStorage.getItem(KEY) ?? "{}") ?? {};
  } catch {
    // Unreadable, or no storage: as Home starts.
  }
  return { show: was.show === "list" ? "list" : "grid", sets: HOME_SETS.filter((set) => Array.isArray(was.sets) && was.sets.includes(set)).slice(0, 1), sort: was.sort === "name" ? "name" : "manual", size: was.size === "small" || was.size === "large" ? was.size : "medium", tips: was.tips === true };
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
