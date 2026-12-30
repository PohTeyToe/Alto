// The screen currently shown in Blueprints and the routes opened onto it, kept reply drafts (alto-ui/own-kept), and live
// refreshes when the file changes: rows that come in above keep the one you're reading in place (keepPlace), and nothing replaces the screen
// while you write or an action is on its way.
import { errorText } from "alto-ui/error-text";
import { ownKept, type Own } from "alto-ui/own-kept";
import { keepPlace, onNavigate } from "./page";
import { liveRead, load, routeOf, type Asking, type BlueprintShown, type HistoryShown, type Shown } from "./routes";

/** The one screen there is: App draws it, and what changes it goes through setShown. */
let shown: Shown | undefined;
const drawn = new Set<() => void>();
export const currentShown = () => shown;
export function setShown(next: Shown) {
  shown = next;
  for (const draw of drawn) draw();
}
/** For App's useSyncExternalStore, with currentShown. */
export function onShown(draw: () => void) {
  drawn.add(draw);
  return () => void drawn.delete(draw);
}

/** Counts the times a route was opened: only the newest one's answer shows. */
let visit = 0;
/**
 * Reads the address's route whole and shows it: at the start, on a step in the page (go), on Back and Forward, and when
 * you ask for what's newer. What's on screen stays until then.
 */
export async function show() {
  const n = ++visit;
  const route = routeOf(location);
  let next: Shown;
  try {
    next = withKept(await load(route));
  } catch (e) {
    next = { name: "problem", text: errorText(e), ...(route.name !== "list" && { back: "/" }) };
  }
  if (n !== visit) return;
  setShown(next);
  flushMissed();
}
/** Shows the address's route from here on: now, and as it changes. */
export function openRoutes() {
  onNavigate(() => void show());
  window.addEventListener("popstate", () => void show());
  void show();
}

/** The file open here, and the person's own (alto-ui/own-kept), for what's kept of a reply, by proposal. */
let fileId = "";
let own!: Own;
const askKey = (proposal: number) => `blueprints:ask:${fileId}:${proposal}`;
export const clearAsk = (proposal: number) => own.keep(askKey(proposal), undefined);

export function initKept(id: string) {
  fileId = id;
  own = ownKept({
    left: () => shown?.name === "blueprint" && setShown(withKept({ ...shown, asking: undefined })),
    known: (_, now) => shown?.name === "blueprint" && shown.front && !now.has(askKey(shown.front.proposal.id)) && own.kept(askKey(shown.front.proposal.id)) !== undefined && setShown(withKept({ ...shown, asking: undefined })),
  });
}

/** `s` with the reply kept for its change in front, when it still takes one: what was typed before the tab slept. */
export function withKept(s: Shown): Shown {
  if (s.name !== "blueprint" || !s.front || s.asking) return s;
  const p = s.front.proposal;
  const asking = own.kept<Asking>(askKey(p.id));
  const open = p.status === "pending" || (p.edit && p.status === "applied" && asking?.kind === "comment");
  return asking && open ? { ...s, asking } : s;
}

/** The blueprint on screen, changed by `patch` (the review bar's field, a constraint, an action, its failure). */
export function patch(p: Partial<BlueprintShown>) {
  if (shown?.name !== "blueprint") return caughtUp();
  // What's typed to send back or reject with is kept until it's sent or cancelled: Alto may put the tab to sleep.
  if ("asking" in p && shown.front) own.keep(askKey(shown.front.proposal.id), p.asking?.text.trim() ? p.asking : undefined);
  setShown({ ...shown, ...p });
  caughtUp();
}

export function patchHistory(p: Partial<HistoryShown>) {
  if (shown?.name === "history") setShown({ ...shown, ...p });
  caughtUp();
}

/**
 * What changed in the file while it is on screen, read in without moving what you're reading: rows that came in above
 * keep the one you're on in place (keepPlace). Nothing is read in while you write or an action is on its way. One read
 * at a time: a change heard during one reads once more after it, so an older answer never has the last word. Heard
 * before the first screen is up: read once it is (missed).
 */
let reading = false;
let again = false;
let missed = false;
/** A change heard while the screen held still (held): read once it doesn't, before the next decision is made on it. */
let held = false;
const holding = (s: Shown) => s.name === "problem" || (s.name === "blueprint" && !!(s.busy || s.asking || s.rule)) || (s.name === "history" && !!(s.busy || s.removing));
function caughtUp() {
  if (held && shown && !holding(shown)) {
    held = false;
    void refresh();
  }
}
export function flushMissed() {
  if (missed) {
    missed = false;
    void refresh();
  }
}
export async function refresh() {
  if (reading) {
    again = true;
    return;
  }
  reading = true;
  try {
    do {
      again = false;
      await readIn();
    } while (again);
  } finally {
    reading = false;
  }
}
async function readIn() {
  const s = shown;
  if (!s) {
    missed = true;
    return;
  }
  if (holding(s)) {
    held = s.name !== "problem";
    return;
  }
  let next: Shown;
  try {
    next = await liveRead(s, routeOf(location));
  } catch {
    // Quiet: the next change reads again.
    return;
  }
  if (shown !== s) return;
  keepPlace(() => setShown(next));
}
