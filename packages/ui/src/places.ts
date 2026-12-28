/**
 * Where on the page each history entry was left. Back, Forward and a reload go there again: the browser would, but before
 * the page is drawn, so no further than what is there by then, and in an element that scrolls not at all. A new entry (a
 * link, a picker) has no place yet, and starts at its title or the heading it names. Kept for the tab, so also a visit to
 * another site comes back to it.
 */
type Where = {
  /** Where the places are in sessionStorage. */
  key: string;
  /** What is drawn at an address. Between two entries with the same nothing is drawn anew, so the way back goes at once. */
  page: () => string;
  /** What scrolls: the page itself, unless given. */
  scroller?: Element;
};
let where: Where | undefined;
let places: Record<string, number> = {};
let entry = "";
let place: number | undefined;
let drawn = "";
let soon: ReturnType<typeof setTimeout> | undefined;

const scroller = () => where!.scroller ?? document.scrollingElement!;
const entryHere = () => (history.state as { entry?: string } | null)?.entry;

function save() {
  clearTimeout(soon);
  soon = undefined;
  const box = scroller();
  // A page left before its text came is too short to have been read anywhere: it keeps the place it had.
  if (box.scrollHeight - (where!.scroller ? box.clientHeight : innerHeight) + 1 < (place ?? 2)) return;
  places[entry] = box.scrollTop;
  try {
    sessionStorage.setItem(where!.key, JSON.stringify(places));
  } catch {
    // Storage blocked: the places last as long as the page.
  }
}

function arrive() {
  // Each entry has its own, and in WebKit one made by a link to a heading doesn't take it over from the one before.
  history.scrollRestoration = "manual";
  const known = entryHere();
  entry = known ?? crypto.randomUUID();
  place = places[entry];
  drawn = where!.page();
  // Beside what a router keeps there.
  if (!known) history.replaceState({ ...(history.state as object | null), entry }, "");
}

/** Notes where the page is, before a jump in it that isn't a click on a link. */
export function leavePlace() {
  if (!where) return;
  // Pushed since by the page itself, which no event tells.
  if (entryHere() !== entry) arrive();
  save();
}

/** Goes to where this entry was left, for a page that is drawn now. False for a new one. */
export function goToPlace(): boolean {
  if (!where) return false;
  if (entryHere() !== entry) arrive();
  if (place === undefined) return false;
  scroller().scrollTo({ top: place, behavior: "instant" });
  return true;
}

function back() {
  const known = !!entryHere();
  const same = where!.page() === drawn;
  // What is on screen is still the entry that is left. But a link to a heading comes here too, once the page has jumped:
  // its click noted the place.
  if (known || !same) save();
  arrive();
  if (same) goToPlace();
}

// While it is read, too: what a page in a frame, as in Alto, writes as it goes is lost in Chromium.
const scrolled = () => void (soon ??= setTimeout(leavePlace, 100));

/** Keeps the places from now on. Returns what ends it. */
export function keepPlaces(on: Where): () => void {
  where = on;
  try {
    places = JSON.parse(sessionStorage.getItem(on.key) ?? "{}") as typeof places;
  } catch {
    // As above.
  }
  const target = on.scroller ?? window;
  arrive();
  // Before a router's own, and before hashchange, which draw the page.
  addEventListener("popstate", back, true);
  addEventListener("pagehide", leavePlace);
  document.addEventListener("click", leavePlace, true);
  target.addEventListener("scroll", scrolled, { passive: true });
  return () => {
    clearTimeout(soon);
    soon = where = undefined;
    history.scrollRestoration = "auto";
    removeEventListener("popstate", back, true);
    removeEventListener("pagehide", leavePlace);
    document.removeEventListener("click", leavePlace, true);
    target.removeEventListener("scroll", scrolled);
  };
}
