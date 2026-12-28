// Schedules for LiveWorkers: env.alto.schedule() and onSchedule(), the same on every host.
//
// One implementation, used by the cloud's supervisor (worker.ts, AppRunner) and, through the host kit
// (packages/host-kit/kit.ts), by any other Alto host. It needs two things from the runtime it runs on:
//   - a SQLite to keep its table in (`exec`: the supervisor's own, never the app's), with transactions (`atomic`);
//   - one primitive, "wake me at T, at least once" (`setAlarm`): a Durable Object alarm in the cloud,
//     altod's one timer for all its files (packages/altod/src/wakes.ts). The runtime calls `run()` when it fires.
//
// Delivery is at least once: a schedule's row goes only after its handler
// resolved. A handler that throws, or a process that dies under it, is tried again after 5 s, doubling up to
// 5 min, LIMITS.attempts times in all; then the schedule is dropped. A handler can run twice for one schedule
// and must be idempotent; `id` is the same on every try and `attempt` counts from 1. An app that can't be started is
// no try (NotReached): the schedule waits as it is, however long, and the host says when to look again.
//
// The schedule being delivered isn't pending: it doesn't count toward the cap, so a handler that re-arms itself
// can always do so, and a key doesn't replace it. `schedule(when, data, { key })` replaces every pending
// schedule of this LiveWorker with that key, in one transaction; without a key nothing is replaced.

/** Runs one statement and returns its rows (empty for a write). */
export type ScheduleExec = (sql: string, ...params: (string | number | null)[]) => Record<string, unknown>[];

export interface ScheduleRuntime {
  exec: ScheduleExec;
  /** Runs `fn`'s statements as one transaction: all of what it writes, or nothing when it throws (Durable Objects: transactionSync). */
  atomic(fn: () => void): void;
  /** Wake `run()` at `at` (ms since the epoch), replacing any earlier wake; null: no wake is needed. */
  setAlarm(at: number | null): Promise<void> | void;
  now?(): number;
  log?(event: string, fields: Record<string, unknown>): void;
}

export const SCHEDULE_LIMITS = {
  /** Pending schedules per LiveWorker. */
  pending: 100,
  dataBytes: 16 * 1024,
  /** A schedule is at most this far ahead. */
  aheadMs: 366 * 86400_000,
  /** Tries before a schedule whose handler keeps throwing is dropped (about a day at the 5 min cap). */
  attempts: 300,
  /** The wait before the second try; it doubles up to retryMaxMs. */
  retryMs: 5_000,
  retryMaxMs: 5 * 60_000,
  /** Due schedules delivered per wake; the rest go on the next one. */
  batch: 20,
  /** The least time from one wake to the next, however soon a schedule is due: a handler that schedules itself for now runs again this much later. */
  wakeGapMs: 1_000,
  /** Characters in a schedule's key. */
  keyChars: 256,
} as const;

/** env.alto.schedule(when, data, options). */
export interface ScheduleOptions {
  /** Replaces any pending schedule of this LiveWorker with the same key. */
  key?: string;
}

/** The app's code couldn't be started for a schedule (its onUpgrade fails, say), so its handler never ran. `why`: the error. */
export class NotReached {
  readonly why: unknown;
  constructor(why: unknown) {
    this.why = why;
  }
}

/** What delivers one schedule to the app: resolves when onSchedule resolved, throws when it threw, and answers NotReached when it was never called. */
export type Deliver = (id: string, data: unknown, info: { attempt: number }) => Promise<void | NotReached>;

/**
 * How a wake ended. "done": the next one is armed. "waiting": the LiveWorker can't run or was stopped, and NotReached:
 * its code couldn't be started; then what is due waits, on the same try, and no wake is armed for it. The host arms or
 * wakes again once it can run, or to look whether it can.
 */
export type WakeEnd = "done" | "waiting" | NotReached;

export class Schedules {
  readonly #rt: ScheduleRuntime;
  /** Ids whose handler is running now: not pending. */
  readonly #delivering = new Set<string>();
  /**
   * The wake this set last (null: none), undefined while unknown: a wake that would not change is not set again. On a
   * Durable Object, setting or deleting an alarm holds the whole object, often for a second: the Board's reads stalled
   * on the five a wake used to set (AUI-1091).
   */
  #armed: number | null | undefined;
  /** When the last wake came. */
  #wokeAt = 0;
  /** When the schedule being delivered would be tried again were the process to die under its handler. */
  #retryAt = 0;

  constructor(runtime: ScheduleRuntime) {
    this.#rt = runtime;
    runtime.exec(`CREATE TABLE IF NOT EXISTS schedules (id TEXT PRIMARY KEY, at INTEGER, data TEXT, attempts INTEGER NOT NULL DEFAULT 0, key TEXT)`);
    // A table made before `attempts` (how many times its handler threw) and `key` were columns.
    const columns = new Set(runtime.exec(`PRAGMA table_info(schedules)`).map((r) => r.name));
    if (!columns.has("attempts")) runtime.exec(`ALTER TABLE schedules ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0`);
    if (!columns.has("key")) runtime.exec(`ALTER TABLE schedules ADD COLUMN key TEXT`);
  }

  /** A WHERE clause that leaves out the schedules being delivered, and its parameters. */
  #pending(): [string, string[]] {
    const ids = [...this.#delivering];
    return ids.length ? [`id NOT IN (${ids.map(() => "?").join(", ")})`, ids] : ["1", []];
  }

  #now() {
    return this.#rt.now?.() ?? Date.now();
  }

  /**
   * env.alto.schedule(when, data, options): runs onSchedule(data) at `at` (ms). Returns the schedule's id. With
   * `options.key`, it replaces any pending schedule with that key.
   */
  async schedule(at: unknown, data: unknown, options?: unknown): Promise<string> {
    if (typeof at !== "number" || !Number.isFinite(at)) throw new Error("schedule(when): a delay in ms or a Date.");
    const now = this.#now();
    const when = Math.max(at, now);
    if (when > now + SCHEDULE_LIMITS.aheadMs) throw new Error("schedule(): at most a year ahead.");
    const text = JSON.stringify(data ?? null);
    const maxBytes = SCHEDULE_LIMITS.dataBytes;
    // UTF-8 takes at least one byte per UTF-16 code unit, so skip encoding obvious oversize inputs.
    if (text.length > maxBytes || new TextEncoder().encode(text).byteLength > maxBytes) {
      throw new Error("schedule(): data is over 16 KB.");
    }
    const key = scheduleKey(options);
    const exec = this.#rt.exec;
    const [pending, params] = this.#pending();
    // Counted without the rows it replaces.
    const others = key === null ? "" : " AND (key IS NULL OR key != ?)";
    const n = exec(`SELECT count(*) AS n FROM schedules WHERE ${pending}${others}`, ...params, ...(key === null ? [] : [key]))[0]!.n as number;
    if (n >= SCHEDULE_LIMITS.pending) throw new Error(`schedule(): at most ${SCHEDULE_LIMITS.pending} pending.`);
    const id = crypto.randomUUID();
    await this.#change(() => {
      if (key !== null) exec(`DELETE FROM schedules WHERE key = ? AND ${pending}`, key, ...params);
      exec(`INSERT INTO schedules (id, at, data, key) VALUES (?, ?, ?, ?)`, id, when, text, key);
    });
    return id;
  }

  /** env.alto.cancelSchedule(id). */
  async cancel(id: unknown): Promise<boolean> {
    if (typeof id !== "string") return false;
    await this.#change(() => this.#rt.exec(`DELETE FROM schedules WHERE id = ?`, id));
    return true;
  }

  /**
   * Writes, and sets the wake that takes. One transaction, with the read of that wake: whatever fails in it (a full
   * disk, a lock), nothing was changed, so an app that hears of it can try again without having a schedule twice. A
   * Durable Object keeps that promise for the alarm too: it is set in the same turn as the transaction, with no await
   * between them, and the runtime writes both or neither.
   */
  async #change(write: () => void): Promise<void> {
    let next: number | null = null;
    this.#rt.atomic(() => {
      write();
      next = this.#next();
    });
    await this.#wake(next);
  }

  /**
   * Sets the runtime's wake to the earliest schedule (or none), unless it is set to that already. A schedule being
   * delivered counts as due when its retry would be (SCHEDULE_LIMITS.retryMs from now), not at its own time, which has
   * come: armed at that, a handler's own schedule or cancel set the wake to "now" and run() then set it again (each a
   * hold on a Durable Object, AUI-1091). The process dying under a handler still has it tried again that soon.
   */
  async arm(): Promise<void> {
    await this.#wake(this.#next());
  }

  /** When the runtime's wake should come: null for none. */
  #next(): number | null {
    const [pending, params] = this.#pending();
    const rows = this.#rt.exec(`SELECT min(at) AS at FROM schedules WHERE ${pending}`, ...params);
    const own = (rows[0]?.at as number | null | undefined) ?? null;
    const retry = this.#delivering.size ? this.#retryAt : null;
    const due = own === null ? retry : retry === null ? own : Math.min(own, retry);
    // The last wake is never later than now: on a machine whose clock was set back it would hold every schedule until then.
    return due === null ? null : Math.max(due, Math.min(this.#wokeAt, this.#now()) + SCHEDULE_LIMITS.wakeGapMs);
  }

  async #wake(next: number | null): Promise<void> {
    if (next === this.#armed) return;
    this.#armed = next;
    try {
      await this.#rt.setAlarm(next);
    } catch (e) {
      if (this.#armed === next) this.#armed = undefined;
      throw e;
    }
  }

  /** The runtime's wake was set or deleted by someone else: the next arm() sets it whatever it was. */
  forget() {
    this.#armed = undefined;
  }

  /**
   * The runtime's wake: delivers what is due, then arms the next wake. `deliver` undefined: the LiveWorker can't
   * run right now (no build started); its schedules wait. `canRun`, asked before each delivery and after one that
   * failed: false (the LiveWorker went to Trash or its host stops) ends the batch there, "waiting" as with
   * `deliver` undefined. A handler that this cut off didn't fail: its schedule stays due, on the same try. So does one
   * `deliver` couldn't reach, which ends the batch too: the next one would find the app the same.
   */
  async run(deliver: Deliver | undefined, canRun: () => boolean): Promise<WakeEnd> {
    // The wake that called this is spent: none is set now.
    this.#armed = null;
    this.#wokeAt = this.#now();
    // Nothing can run them now: they wait, with no wake, until a schedule, a cancel or the host (a restore) arms it.
    if (!deliver) return "waiting";
    const exec = this.#rt.exec;
    const due = exec(`SELECT id, data, attempts FROM schedules WHERE at <= ? ORDER BY at LIMIT ${SCHEDULE_LIMITS.batch}`, this.#now());
    {
      for (const row of due) {
        if (!canRun()) return "waiting";
        // Cancelled or replaced by a handler earlier in this batch.
        if (!exec(`SELECT 1 AS x FROM schedules WHERE id = ?`, row.id as string).length) continue;
        const attempt = (row.attempts as number) + 1;
        this.#delivering.add(row.id as string);
        this.#retryAt = this.#now() + SCHEDULE_LIMITS.retryMs;
        try {
          const answer = await deliver(row.id as string, JSON.parse(row.data as string), { attempt });
          if (answer instanceof NotReached) return canRun() ? answer : "waiting";
          exec(`DELETE FROM schedules WHERE id = ?`, row.id as string);
        } catch (e) {
          if (!canRun()) return "waiting";
          const message = e instanceof Error ? e.message : String(e);
          if (attempt >= SCHEDULE_LIMITS.attempts) {
            exec(`DELETE FROM schedules WHERE id = ?`, row.id as string);
            this.#rt.log?.("schedule-dropped", { attempts: attempt, message });
          } else {
            const wait = Math.min(SCHEDULE_LIMITS.retryMs * 2 ** (attempt - 1), SCHEDULE_LIMITS.retryMaxMs);
            exec(`UPDATE schedules SET attempts = ?, at = ? WHERE id = ?`, attempt, this.#now() + wait, row.id as string);
            this.#rt.log?.("schedule-error", { attempt, retryInMs: wait, message });
          }
        } finally {
          this.#delivering.delete(row.id as string);
        }
      }
    }
    await this.arm();
    return "done";
  }

  /** Forgets every schedule (the LiveWorker was deleted). */
  clear() {
    this.#rt.exec(`DELETE FROM schedules`);
  }
}

function scheduleKey(options: unknown): string | null {
  if (options === undefined || options === null) return null;
  if (typeof options !== "object") throw new Error("schedule(when, data, options): options is an object.");
  const key = (options as ScheduleOptions).key;
  if (key === undefined || key === null) return null;
  if (typeof key !== "string" || key.length === 0 || key.length > SCHEDULE_LIMITS.keyChars) {
    throw new Error(`schedule(): key is a string of 1 to ${SCHEDULE_LIMITS.keyChars} characters.`);
  }
  return key;
}
