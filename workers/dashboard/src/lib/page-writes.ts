// The shell's writes of an app's page into the browser's history (AppView showInUrl), few enough for WebKit: it refuses
// more than 100 in 10 seconds, the app's frame counted in, and React Router loads Alto anew for a push that is refused.
// So writes in place are gathered (the last one wins), and while an app moves that fast its step isn't one of its own:
// it takes the place of the last.

/** What a write in place puts on the step that shows. */
export type PageWrite = { url: string; usr: Record<string, unknown> };

const EVERY_MS = 500;
const AGAIN_MS = 2000;
const SPAN_MS = 10_000;
/** Writes in SPAN_MS, the frames' own too, from which no step is added. */
const MANY = 70;

const recent: number[] = [];
/** Router indices can be reused after Back and a new push. Only the original key can take the write. */
type Waiting = { key: string | undefined; write: PageWrite; put: (write: PageWrite) => void };
const pending = new Map<number | undefined, Waiting>();
let timer: ReturnType<typeof setTimeout> | undefined;
let last = -Infinity;

/** A write in the history, by the shell or as an app's frame reports. */
export function countWrite(): void {
  recent.push(performance.now());
  if (recent.length > MANY) recent.shift();
}

/** Whether a step can be added now. */
export function canPush(): boolean {
  return recent.length < MANY || recent[0]! <= performance.now() - SPAN_MS;
}

const stepShown = () => window.history.state as { idx?: number; key?: string } | null;

/** What the step that shows will say once a gathered write is in; undefined with none waiting for it. */
export function waiting(): PageWrite | undefined {
  const step = stepShown();
  const item = pending.get(step?.idx);
  return item && item.key === step?.key ? item.write : undefined;
}

/** The step that shows takes `write`, by `put`, which throws when the browser refuses it: at once, or with what else comes soon. */
export function writeSoon(write: PageWrite, put: (write: PageWrite) => void): void {
  const step = stepShown();
  pending.delete(step?.idx);
  pending.set(step?.idx, { key: step?.key, write, put });
  if (pending.size > 200) pending.delete(pending.keys().next().value);
  if (timer === undefined) next(last + EVERY_MS - performance.now());
}

function next(ms: number) {
  if (ms <= 0) return writeNow();
  timer = setTimeout(writeNow, ms);
}

/** Puts in what waits: before a step is added, and as Alto goes away. Refused, it waits on. */
export function writeNow(): void {
  clearTimeout(timer);
  timer = undefined;
  const step = stepShown();
  const now = pending.get(step?.idx);
  if (!now) return;
  pending.delete(step?.idx);
  if (now.key !== step?.key) return;
  last = performance.now();
  try {
    now.put(now.write);
    countWrite();
  } catch {
    if (!pending.has(step?.idx)) pending.set(step?.idx, now);
    timer ??= setTimeout(writeNow, AGAIN_MS);
  }
}

// Restore the destination before React Router reads its state.
window.addEventListener("popstate", writeNow, { capture: true });
window.addEventListener("pagehide", writeNow);
