/**
 * Where on the page each history entry was left. Back and Forward go there again: the browser would, but before the page
 * is drawn, so no further than what is there by then. A new entry (a link, a picker) has no place yet, and starts at its
 * title or the heading it names.
 */
const places = new Map<string, number>();
let entry = "";
let place: number | undefined;

function arrive() {
  const known = (history.state as { entry?: string } | null)?.entry;
  entry = known ?? crypto.randomUUID();
  place = places.get(entry);
  if (!known) history.replaceState({ entry }, "");
}
history.scrollRestoration = "manual";
arrive();
// Before hashchange, which draws the page (App.tsx useRoute).
addEventListener("popstate", arrive);
addEventListener("scroll", () => places.set(entry, scrollY), { passive: true });

/** Goes to where this entry was left, for a page that is drawn now. False for a new one. */
export function goToPlace(): boolean {
  if (place === undefined) return false;
  window.scrollTo({ top: place, behavior: "instant" });
  return true;
}
