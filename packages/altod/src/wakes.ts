// When files next have a schedule due, and the one timer that wakes them for it. The schedules are each file's own, in
// its host.sqlite (the kit's Schedules, files.ts), and altod reads the next one's time from there at start. So nothing
// here is on disk, and no second record can disagree with the file's.
import { SCHEDULE_LIMITS } from "./kit.ts";

/** The longest wait before the clock is read again: a timer stands still while the computer sleeps, and one set for more than 24 days fires at once. */
const CHECK_MS = 10_000;
/** How soon a file that found every box slot in use is tried again. */
const BUSY_MS = 5_000;
const { wakeGapMs } = SCHEDULE_LIMITS;

type Next = number | "read";

/** Why, how many tries in a row failed, and when the next may come on the monotonic clock. */
type Retry = Omit<NotWoken, "boxDetail"> & {
  boxKey: string | undefined;
  tries: number;
  until: number;
};

export interface WakeDetail {
  /** Different host errors and paths can give the caller the same message. */
  hostDetail?: string;
  /** The app log gets the full startup error. Only its key survives until the next try. */
  boxDetail?: { key: string; line: string };
  /** For a resource limit the box key also identifies why the schedules wait. */
  boxLimit?: boolean;
}

/** Why a file's schedules couldn't be read or run. Neither costs a handler a try. */
export interface NotWoken extends WakeDetail {
  why: string;
  /** Every box slot is in use. */
  busy: boolean;
  /** A call can recheck permissions before the next timed read. */
  retryOnCall?: boolean;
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
  onLog: (id: string, line: string) => void;
  onAppLog: (id: string, line: string) => void;
  /** Logs a reason an app may have written: its onUpgrade's error, or why its module doesn't load. */
  scheduleError: (id: string, line: string) => void;
}) {
  // A read can wait alongside an existing wake. The wake may come first, or the kit may read the same
  // time and skip setting it again. A file still runs only one read or wake at a time.
  const next = new Map<string, number>();
  // Eviction loses the kit's last wake time. Keep the gap even when the file has no schedules left.
  const gaps = new Map<string, number>();
  const reads = new Map<string, Retry>();
  /** A failed wake is forgotten only when a wake succeeds, the box starts or the file is deleted. */
  const failing = new Map<string, Retry>();
  /** `asked`: what was asked for since that wake began: a new time, "none" when nothing is due any more, or "gone". */
  const waking = new Map<string, { asked?: number | "none" | "gone"; ended: Promise<void> }>();
  let timer: NodeJS.Timeout | undefined;
  let on = false;
  let queued = false;

  /** Wakes the files that are due, the longest due first, and sets the timer for the one after them. */
  function tick() {
    clearTimeout(timer);
    if (!on) return;
    const wall = o.now();
    const monotonic = performance.now();
    let delay = Infinity;
    for (const [id, until] of gaps) {
      if (until <= wall) gaps.delete(id);
      else {
        // As in Schedules, a clock set back can't make the last wake later than now.
        const end = Math.min(until, wall + wakeGapMs);
        if (end < until) gaps.set(id, end);
        delay = Math.min(delay, end - wall);
      }
    }
    // Keep the requested time in `next` so starting the box can lift just the retry delay.
    const due: { id: string; at: Next; wait: number }[] = [];
    function consider(id: string, at: Next, wait: number) {
      if (waking.has(id)) return;
      if (wait > 0) delay = Math.min(delay, wait);
      else due.push({ id, at, wait });
    }
    for (const [id, at] of next) {
      const wallWait = Math.max(at, gaps.get(id) ?? at) - wall;
      const retry = failing.get(id);
      consider(id, at, retry ? Math.max(wallWait, retry.until - monotonic) : wallWait);
    }
    for (const [id, retry] of reads) consider(id, "read", retry.until - monotonic);
    for (const { id, at } of due.sort((a, b) => a.wait - b.wait)) {
      if (waking.size >= o.atOnce) return;
      if (waking.has(id)) continue;
      if (at !== "read") {
        next.delete(id);
        reads.delete(id);
      }
      const ended = Promise.resolve(id)
        .then(at === "read" ? o.read : o.wake)
        .catch((e: unknown): NotWoken => ({ why: String(e), busy: false }))
        .then((failed) => {
          const { asked } = waking.get(id)!;
          waking.delete(id);
          if (!on) return;
          after(id, at, failed, asked);
          // Wakes finishing together can fill their slots in one pass.
          if (!queued) {
            queued = true;
            queueMicrotask(() => {
              queued = false;
              tick();
            });
          }
        });
      waking.set(id, { ended });
    }
    if (delay < Infinity) timer = setTimeout(tick, Math.min(Math.ceil(delay), CHECK_MS)).unref();
  }

  /** When a file wakes next, now that its wake ended: a failed one is tried again later each time, never before the time asked for since. */
  function after(
    id: string,
    at: Next,
    failed: NotWoken | undefined,
    asked: number | "none" | "gone" | undefined,
  ) {
    const retries = at === "read" ? reads : failing;
    if (!failed || asked === "gone" || (at === "read" && asked !== undefined)) {
      retries.delete(id);
      if (typeof asked === "number") next.set(id, asked);
      else if (asked === "none") next.delete(id);
      return;
    }
    const before = retries.get(id);
    // A lock can clear long before the next permission check, and calls can't retry it.
    const tries =
      at === "read" && before?.retryOnCall && !failed.retryOnCall ? 0 : (before?.tries ?? 0);
    const { boxDetail, ...retry } = failed;
    const boxChanged = boxDetail?.key !== before?.boxKey;
    const whyChanged =
      failed.boxLimit || before?.boxLimit ? boxChanged : failed.why !== before?.why;
    // Once for each reason, however often it is tried again.
    if (failed.hostDetail && failed.hostDetail !== before?.hostDetail)
      o.onLog(id, failed.hostDetail);
    if (boxDetail && boxChanged) o.onAppLog(id, boxDetail.line);
    if (whyChanged) {
      const line = at === "read" ? failed.why : `its due schedules wait: ${failed.why}`;
      if (at === "read" || failed.busy) o.log(`${id}: ${line}`);
      else o.scheduleError(id, line);
    }
    const until =
      performance.now() +
      (failed.busy
        ? BUSY_MS
        : Math.min(SCHEDULE_LIMITS.retryMs * 2 ** tries, SCHEDULE_LIMITS.retryMaxMs));
    retries.set(id, {
      ...retry,
      boxKey: boxDetail?.key,
      tries: failed.busy ? tries : tries + 1,
      until,
    });
    if (at !== "read" && asked !== "none") next.set(id, asked ?? at);
  }

  return {
    canReadNow(id: string) {
      const pending = reads.get(id);
      return !pending || pending.retryOnCall === true;
    },
    /**
     * At startup or when a file opens, retries failures to open the database, settle the build
     * or read the next alarm. A call that still lacks permission keeps the scheduled retry.
     */
    retryRead(id: string, failed: NotWoken | undefined) {
      const pending = reads.get(id);
      if (pending && !pending.retryOnCall) return;
      if (pending && failed?.retryOnCall) {
        if (pending.why !== failed.why) o.log(`${id}: ${failed.why}`);
        pending.why = failed.why;
        return;
      }
      if ((!pending && !failed) || waking.get(id)?.asked === "gone") return;
      after(id, "read", failed, undefined);
      tick();
    },
    /**
     * Wakes `id` at `at`, in place of any earlier time, but one whose wakes fail no sooner than its next try; null:
     * nothing of it is due.
     */
    set(id: string, at: number | null) {
      reads.delete(id);
      const running = waking.get(id);
      if (running) {
        if (running.asked !== "gone") running.asked = at ?? "none";
        return;
      }
      if (at === null) next.delete(id);
      else next.set(id, at);
      tick();
    },
    woke(id: string, at: number) {
      if (on && waking.get(id)?.asked !== "gone") gaps.set(id, at + wakeGapMs);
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
      gaps.delete(id);
      reads.delete(id);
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
      gaps.clear();
      await Promise.all([...waking.values()].map((w) => w.ended));
    },
  };
}
