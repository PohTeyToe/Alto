/**
 * Where on the page each history entry was left. Back, Forward and a reload go there again: the browser would, but before
 * the page is drawn, so no further than what is there by then. A new entry (a link, a picker) has no place yet, and starts
 * at its title or the heading it names. Kept for the tab, so also a visit to another site comes back to it.
 */
const KEY = "examples:places";
let places: Record<string, number> = {};
try {
  places = JSON.parse(sessionStorage.getItem(KEY) ?? "{}") as typeof places;
} catch {
  // Storage blocked: the places last as long as the page.
}
let entry = "";
let place: number | undefined;
let soon: ReturnType<typeof setTimeout> | undefined;

function leave() {
  clearTimeout(soon);
  soon = undefined;
  // A page left before its text came is too short to have been read anywhere: it keeps the place it had.
  if (document.documentElement.scrollHeight - innerHeight + 1 < (place ?? 2)) return;
  places[entry] = scrollY;
  try {
    sessionStorage.setItem(KEY, JSON.stringify(places));
  } catch {
    // As above.
  }
}

function arrive() {
  const known = (history.state as { entry?: string } | null)?.entry;
  entry = known ?? crypto.randomUUID();
  place = places[entry];
  if (!known) history.replaceState({ entry }, "");
}
history.scrollRestoration = "manual";
arrive();
// Before hashchange, which draws the page (App.tsx useRoute): what is on screen is still the entry that is left.
let hash = location.hash;
addEventListener("popstate", () => {
  leave();
  arrive();
  // The same page: after a reload, Alto gives the entry back once the page has loaded. Nothing is drawn anew then.
  if (hash === location.hash) goToPlace();
  hash = location.hash;
});
addEventListener("pagehide", leave);
// While it is read, too: what a page in a frame, as in Alto, writes as it goes is lost in Chromium.
addEventListener("scroll", () => (soon ??= setTimeout(leave, 100)), { passive: true });

/** Goes to where this entry was left, for a page that is drawn now. False for a new one. */
export function goToPlace(): boolean {
  if (place === undefined) return false;
  window.scrollTo({ top: place, behavior: "instant" });
  return true;
}
