// When files next have a schedule due, and the one timer that wakes them for it. The schedules are each file's own, in
// its host.sqlite (the kit's Schedules, files.ts), and altod reads the next one's time from there at start. So nothing
// here is on disk, and no second record can disagree with the file's.
import { SCHEDULE_LIMITS } from "./kit.ts";

/** The longest wait before the clock is read again: a timer stands still while the computer sleeps, and one set for more than 24 days fires at once. */
const CHECK_MS = 10_000;
/** How soon a file that found every box slot in use is tried again. */
const BUSY_MS = 5_000;

/** A retry of the startup read has no known due time yet. */
type Next = number | "read";

/** Why a file's schedules couldn't be read or run. Neither costs a handler a try. */
export interface NotWoken {
  why: string;
  /** Every box slot is in use. */
  busy: boolean;
}

export function createWakes(o: {
  now: () => number;
  /** The most files woken at once: many due together mustn't start every box together. */
  atOnce: number;
  /** Reads the next schedule again, without starting a box. */
  read: (id: string) => Promise<NotWoken | undefined>;
  /** Runs a file's due schedules. */
  wake: (id: string) => Promise<NotWoken | undefined>;
  log: (line: string) => void;
  /** Logs a reason an app may have written: its onUpgrade's error, or why its module doesn't load. */
  scheduleError: (id: string, line: string) => void;
}) {
  // A file waits for a read or a wake (in `next`), is doing one (in `waking`, never in `next`) or neither.
  // A failed read is forgotten as soon as the schedules are known. A failed wake is forgotten only when a wake
  // succeeds, the box starts (started) or the file is deleted (gone). What is asked for during a read or wake
  // waits in `asked` for its end (after), so a file is never woken twice at once.
  const next = new Map<string, Next>();
  /** `asked`: what was asked for since that wake began: a new time, "none" when nothing is due any more, or "gone". */
  const waking = new Map<string, { asked?: number | "none" | "gone"; ended: Promise<void> }>();
  /** Why, how many tries in a row failed, and when the next may come on the monotonic clock. */
  const failing = new Map<string, { why: string; tries: number; until: number }>();
  let timer: NodeJS.Timeout | undefined;
  let on = false;

  /** Wakes the files that are due, the longest due first, and sets the timer for the one after them. */
  function tick() {
    clearTimeout(timer);
    if (!on) return;
    const wall = o.now();
    const monotonic = performance.now();
    // Keep the requested time in `next` so starting the box can lift just the retry delay.
    const queue = Array.from(next, ([id, at]) => {
      const wallWait = at === "read" ? 0 : at - wall;
      const retry = failing.get(id);
      return { id, at, wait: retry ? Math.max(wallWait, retry.until - monotonic) : wallWait };
    });
    for (const { id, at, wait } of queue.sort((a, b) => a.wait - b.wait)) {
      // The wake that ends next looks again.
      if (waking.size >= o.atOnce) return;
      if (waking.has(id)) continue;
      if (wait > 0) {
        timer = setTimeout(tick, Math.min(Math.ceil(wait), CHECK_MS)).unref();
        return;
      }
      next.delete(id);
      const ended = Promise.resolve(id)
        .then(at === "read" ? o.read : o.wake)
        .catch((e: unknown): NotWoken => ({ why: String(e), busy: false }))
        .then((failed) => {
          const { asked } = waking.get(id)!;
          waking.delete(id);
          if (on) after(id, at, failed, asked);
          tick();
        });
      waking.set(id, { ended });
    }
  }

  /** When a file wakes next, now that its wake ended: a failed one is tried again later each time, never before the time asked for since. */
  function after(
    id: string,
    at: Next,
    failed: NotWoken | undefined,
    asked: number | "none" | "gone" | undefined,
  ) {
    if (!failed || asked === "gone" || (at === "read" && asked !== undefined)) {
      failing.delete(id);
      if (typeof asked === "number") next.set(id, asked);
      return;
    }
    const before = failing.get(id);
    const tries = before?.tries ?? 0;
    // Once for each reason, however often it is tried again.
    if (failed.why !== before?.why) {
      const line = at === "read" ? failed.why : `its due schedules wait: ${failed.why}`;
      if (at === "read" || failed.busy) o.log(`${id}: ${line}`);
      else o.scheduleError(id, line);
    }
    const until =
      performance.now() +
      (failed.busy
        ? BUSY_MS
        : Math.min(SCHEDULE_LIMITS.retryMs * 2 ** tries, SCHEDULE_LIMITS.retryMaxMs));
    failing.set(id, { why: failed.why, tries: failed.busy ? tries : tries + 1, until });
    if (asked !== "none") next.set(id, asked ?? at);
  }

  return {
    /** The startup read failed before it could set a wake. */
    retryRead(id: string, failed: NotWoken) {
      after(id, "read", failed, undefined);
    },
    /**
     * Wakes `id` at `at`, in place of any earlier time, but one whose wakes fail no sooner than its next try; null:
     * nothing of it is due.
     */
    set(id: string, at: number | null) {
      const running = waking.get(id);
      if (running) {
        if (running.asked !== "gone") running.asked = at ?? "none";
        return;
      }
      // Opening the file can read its schedules before the retry.
      if (next.get(id) === "read") failing.delete(id);
      if (at === null) next.delete(id);
      else next.set(id, at);
      tick();
    },
    /** `id`'s box started, for a call say: if its wakes failed, what kept it from starting is over, and what is due wakes it now. */
    started(id: string) {
      if (waking.has(id) || !failing.delete(id) || !next.has(id)) return;
      tick();
    },
    /** `id` was deleted: nothing of it is kept, and it isn't woken again. */
    gone(id: string) {
      const running = waking.get(id);
      if (running) running.asked = "gone";
      failing.delete(id);
      next.delete(id);
      tick();
    },
    start() {
      on = true;
      tick();
    },
    /** Wakes no more files. Resolves once the ones being woken have ended. */
    async stop() {
      on = false;
      clearTimeout(timer);
      await Promise.all([...waking.values()].map((w) => w.ended));
    },
  };
}
