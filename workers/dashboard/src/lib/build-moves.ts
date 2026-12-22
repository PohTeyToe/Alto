// Moving a frame to its app's newer build without losing what the page holds. An update applies in one tab, to the one
// record and sandbox every tab of this browser shares; each other frame of the app then moves by itself, here: at once
// where nobody looks and nothing waits, else at its first quiet moment. What waits, the page's agent says
// (workers/sandbox/src/in-use.ts), asked again every ASK_MS; offline, the new build may not load, so nothing moves.

/** What holds a frame on the build it runs: the agent's words ("dropped": text whose field went, never seen sent), work the shell does for it ("call"), no network ("offline"), or a page that doesn't say ("unknown"). */
export type Waits = "typing" | "drag" | "text" | "call" | "unsent" | "dropped" | "recording" | "playing" | "touched" | "offline" | "unknown";

/** A page someone looks at is quiet once it wasn't touched for this long. */
const QUIET_MS = 5000;
/** One nobody looks at, once what was typed last had this long to be saved. */
const AWAY_MS = 2000;
const ASK_MS = 1000;
/** Text that has held an update this long, with no touch since, is told (`held`): the page's agent may have it wrong. */
const HELD_MS = 10 * 60_000;
/** A page that runs answers at once; one served by a sandbox from before this never does. */
const ANSWER_MS = 1000;

/** What the page in `frame` holds; undefined when it doesn't say. */
type Use = { idle: number; waiting?: Waits; owes?: "unsent" | "dropped" };
function askUse(frame: HTMLIFrameElement): Promise<Use | undefined> {
  return new Promise((resolve) => {
    const id = crypto.randomUUID();
    let origin: string;
    try {
      origin = new URL(frame.src).origin;
    } catch {
      return resolve(undefined);
    }
    const done = (use?: Use) => {
      clearTimeout(timer);
      window.removeEventListener("message", heard);
      resolve(use);
    };
    const heard = (e: MessageEvent) => {
      const d = e.data as { type?: unknown; id?: unknown; idle?: unknown; waiting?: unknown; owes?: unknown; dropped?: unknown } | null;
      if (e.source !== frame.contentWindow || e.origin !== origin || d?.type !== "alto:use:reply" || d.id !== id) return;
      // One from before it could say what it owes its host doesn't know: it stays.
      if (typeof d.owes !== "boolean") return done();
      done({ idle: Number(d.idle), ...(d.owes && { owes: d.dropped === true ? "dropped" : "unsent" }), ...(typeof d.waiting === "string" && { waiting: d.waiting as Waits }) });
    };
    const timer = setTimeout(done, ANSWER_MS);
    window.addEventListener("message", heard);
    frame.contentWindow?.postMessage({ type: "alto:use", id }, origin);
  });
}

interface Held {
  frames: () => HTMLIFrameElement[];
  working: () => boolean;
}

/** What holds the frames, and how long ago the person last touched one. */
async function heldBy(o: Held, quiet: number): Promise<{ why?: Waits; idle: number }> {
  if (!navigator.onLine) return { why: "offline", idle: 0 };
  if (o.working()) return { why: "call", idle: 0 };
  const uses = await Promise.all(o.frames().map(askUse));
  const why = uses.map((use): Waits | undefined => (!use ? "unknown" : (use.waiting ?? use.owes ?? (use.idle >= quiet ? undefined : "touched")))).find(Boolean);
  // Work that began while the pages answered counts too.
  return { why: why ?? (o.working() ? "call" : undefined), idle: Math.min(...uses.map((use) => use?.idle ?? 0)) };
}

/** What holds `frames` on what they run: undefined once none waits and none was touched for `quiet` ms. */
export const blockedBy = async (o: Held, quiet: number): Promise<Waits | undefined> => (await heldBy(o, quiet)).why;

/**
 * Calls `move`, once, at the first moment none of `frames` holds something a new page wouldn't have. `working`: the
 * shell has work of theirs in flight. `looked`: the person sees them. `waits` hears what holds them, till then, and
 * `held`, once, that text has held them for HELD_MS without a touch. Answers how to stop.
 */
export function whenQuiet(o: { frames: () => HTMLIFrameElement[]; working: () => boolean; looked: () => boolean; move: () => void; waits?: (why: Waits) => void; held?: () => void }): () => void {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let told = false;
  /** Since when text alone has held them, with no touch. */
  let since: number | undefined;
  const look = async () => {
    const { why, idle } = await heldBy(o, o.looked() ? QUIET_MS : AWAY_MS);
    if (stopped) return;
    const now = Date.now();
    since = why === "text" ? Math.max(since ?? now, now - idle) : undefined;
    if (!told && since !== undefined && now - since >= HELD_MS) {
      told = true;
      o.held?.();
    }
    if (!why) {
      stopped = true;
      return o.move();
    }
    o.waits?.(why);
    timer = setTimeout(() => void look(), ASK_MS);
  };
  void look();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}

/** Text not known to be saved: shown in a field ("text"), or on its way with no field that shows it ("unsent"). */
export type Unsaved = "text" | "unsent";
export const isUnsaved = (why: Waits | undefined): why is Unsaved => why === "text" || why === "unsent";

/**
 * Asks `frames` every ASK_MS, from a moment they held text not known to be saved, for as long as they do. `say` hears
 * which, each time, once it has lasted `after` ms; `end`, once, that they hold none any more. Answers how to stop.
 */
export function whileUnsaved(o: Held & { after: number; say: (why: Unsaved) => void; end: () => void }): () => void {
  const since = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  const look = async () => {
    const { why } = await heldBy(o, 0);
    if (stopped) return;
    // Still at it, or saving it: the next answer says.
    const busy = why === "typing" || why === "drag" || why === "call" || why === "offline";
    if (!isUnsaved(why) && !busy) return o.end();
    if (isUnsaved(why) && Date.now() - since >= o.after) o.say(why);
    timer = setTimeout(() => void look(), ASK_MS);
  };
  timer = setTimeout(() => void look(), ASK_MS);
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
