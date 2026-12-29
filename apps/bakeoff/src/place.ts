// Bakeoff's routes and navigation: / the runs, /runs/<id> one run (/runs/<id>/output its output), and ?base= the
// run's files are compared with when it isn't the default (compare.ts). Real paths, so Alto's address bar shows them
// and a reload or a copied link lands on the same run.
import { useSyncExternalStore } from "react";
import type { useStatewire } from "statewire";
import type { useOnce } from "alto-ui/once";
import type { Commands, State } from "../backend/src/host";
import { baseOfQuery, type Base } from "./compare";

/** `once`: starts a run once, however often it is tried (alto-ui/once). */
export type Client = ReturnType<typeof useStatewire<State | undefined, Commands>> & { once: ReturnType<typeof useOnce> };

export type Place = { run?: number; output?: boolean; base?: Base };
export const placeOf = (path: string, search: string): Place => {
  const m = /^\/runs\/(\d+)(\/output)?$/.exec(path);
  if (!m) return {};
  const base = baseOfQuery(search);
  return { run: Number(m[1]), output: !!m[2], ...(base !== undefined && { base }) };
};
/** A step in history to `url` (a path and query), and the popstate the page reads its place from, as back and forward give. */
const goTo = (url: string) => {
  if (url === location.pathname + location.search) return;
  history.pushState(null, "", url);
  dispatchEvent(new PopStateEvent("popstate"));
};
export const go = (place: Place) => goTo(place.run === undefined ? "/" : `/runs/${place.run}${place.output ? "/output" : ""}${place.base === undefined ? "" : `?base=${place.base}`}`);
// A click on one of the page's own links moves it in place; a new tab or window (a modifier, a middle click) as usual.
window.addEventListener("click", (e) => {
  const a = e.target instanceof Element ? e.target.closest("a") : null;
  if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || a.target || a.origin !== location.origin) return;
  e.preventDefault();
  goTo(a.pathname + a.search);
});
export function usePlace(): Place {
  const url = useSyncExternalStore(
    (listen) => (addEventListener("popstate", listen), () => removeEventListener("popstate", listen)),
    () => location.pathname + location.search,
  );
  const at = new URL(url, location.origin);
  return placeOf(at.pathname, at.search);
}
