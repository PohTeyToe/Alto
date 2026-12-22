// Moving a frame to its app's newer build without losing what the page holds. An update applies in one tab, to the one
// record and sandbox every tab of this browser shares; each other frame of the app then moves by itself, here: at once
// where nobody looks and nothing waits, else at its first quiet moment. What waits, the page's agent says
// (workers/sandbox/src/in-use.ts), asked again every ASK_MS; offline, the new build may not load, so nothing moves.

/** What holds a frame on the build it runs: the agent's words, work the shell does for it ("call"), no network ("offline"), or a page that doesn't say ("unknown"). */
export type Waits = "typing" | "drag" | "text" | "call" | "unsent" | "recording" | "playing" | "touched" | "offline" | "unknown";

/** A page someone looks at is quiet once it wasn't touched for this long. */
const QUIET_MS = 5000;
/** One nobody looks at, once what was typed last had this long to be saved. */
const AWAY_MS = 2000;
const ASK_MS = 1000;
/** Text that holds a page nobody touched for this long is told (`held`): the page's agent may have it wrong. */
const HELD_MS = 10 * 60_000;
/** A page that runs answers at once; one served by a sandbox from before this never does. */
const ANSWER_MS = 1000;

/** What the page in `frame` holds; undefined when it doesn't say. */
function askUse(frame: HTMLIFrameElement): Promise<{ idle: number; waiting?: Waits } | undefined> {
  return new Promise((resolve) => {
    const id = crypto.randomUUID();
    let origin: string;
    try {
      origin = new URL(frame.src).origin;
    } catch {
      return resolve(undefined);
    }
    const done = (use?: { idle: number; waiting?: Waits }) => {
      clearTimeout(timer);
      window.removeEventListener("message", heard);
      resolve(use);
    };
    const heard = (e: MessageEvent) => {
      const d = e.data as { type?: unknown; id?: unknown; idle?: unknown; waiting?: unknown } | null;
      if (e.source !== frame.contentWindow || e.origin !== origin || d?.type !== "alto:use:reply" || d.id !== id) return;
      done({ idle: Number(d.idle), ...(typeof d.waiting === "string" && { waiting: d.waiting as Waits }) });
    };
    const timer = setTimeout(done, ANSWER_MS);
    window.addEventListener("message", heard);
    frame.contentWindow?.postMessage({ type: "alto:use", id }, origin);
  });
}

/** What holds `frames` on what they run: undefined once none waits and none was touched for `quiet` ms. `held` hears of text that has for HELD_MS. */
export async function blockedBy(o: { frames: () => HTMLIFrameElement[]; working: () => boolean; held?: () => void }, quiet: number): Promise<Waits | undefined> {
  if (!navigator.onLine) return "offline";
  if (o.working()) return "call";
  const uses = await Promise.all(o.frames().map(askUse));
  if (uses.some((use) => use?.waiting === "text" && use.idle >= HELD_MS)) o.held?.();
  // Work that began while the pages answered counts too.
  return uses.map((use): Waits | undefined => (!use ? "unknown" : (use.waiting ?? (use.idle >= quiet ? undefined : "touched")))).find(Boolean) ?? (o.working() ? "call" : undefined);
}

/**
 * Calls `move`, once, at the first moment none of `frames` holds something a new page wouldn't have. `working`: the
 * shell has work of theirs in flight. `looked`: the person sees them. `waits` hears what holds them, till then, and
 * `held`, once, that text has for HELD_MS without a touch. Answers how to stop.
 */
export function whenQuiet(o: { frames: () => HTMLIFrameElement[]; working: () => boolean; looked: () => boolean; move: () => void; waits?: (why: Waits) => void; held?: () => void }): () => void {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let told = false;
  const look = async () => {
    const held = () => {
      if (!told) o.held?.();
      told = true;
    };
    const why = await blockedBy({ ...o, held }, o.looked() ? QUIET_MS : AWAY_MS);
    if (stopped) return;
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
