import { useState } from "react";
import { type Order, type SortBy } from "./facets";

/** The orders as they are kept: a "-" before one that runs the other way. */
export const SORTS = (["name", "kind", "from", "author", "category", "size", "date"] as const).flatMap((by) => [by, `-${by}`] as const);

export type Kept = (typeof SORTS)[number];

export const orderFrom = (kept: Kept): Order => ({ by: kept.replace("-", "") as SortBy, back: kept.startsWith("-") });

/** Trash has an order of its own: what was deleted last is first. */
export const TRASH_SORTS = (["name", "kind", "date"] as const).flatMap((by) => [by, `-${by}`] as const);

/** How the person likes to look at their files: kept in the page's own storage, which is only a cache. */
export function useKept<T extends string>(key: string, all: readonly T[], first: T) {
  const [value, set] = useState<T>(() => {
    try {
      const kept = localStorage.getItem(`browse:${key}`) as T | null;
      return kept && all.includes(kept) ? kept : first;
    } catch {
      return first;
    }
  });
  const keep = (next: T) => {
    set(next);
    try {
      localStorage.setItem(`browse:${key}`, next);
    } catch {
      // A private window: for this visit only.
    }
  };
  return [value, keep] as const;
}
