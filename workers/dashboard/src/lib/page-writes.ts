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

let recent: number[] = [];
/** `step`: the one it is for, by React Router's count; `key`: its name for it, which a step pushed in its place later doesn't have. */
type Waiting = { step: number | undefined; key: string | undefined; write: PageWrite; put: (write: PageWrite) => void };
let pending: Waiting | undefined;
/** What waited for a step the person left meanwhile. */
let left: Waiting | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
let last = -Infinity;

/** A write in the history, by the shell or as an app's frame reports. */
export function countWrite(): void {
  recent.push(performance.now());
}

/** Whether a step can be added now. */
export function canPush(): boolean {
  const from = performance.now() - SPAN_MS;
  recent = recent.filter((at) => at > from);
  return recent.length < MANY;
}

const stepShown = () => (window.history.state as { idx?: number } | null)?.idx;
const keyShown = () => (window.history.state as { key?: string } | null)?.key;

/** What the step that shows will say once a gathered write is in; undefined with none waiting for it. */
export function waiting(): PageWrite | undefined {
  if (pending && pending.step !== stepShown()) {
    left = pending;
    pending = undefined;
  }
  return pending?.write;
}

/** The step that shows takes `write`, by `put`, which throws when the browser refuses it: at once, or with what else comes soon. */
export function writeSoon(write: PageWrite, put: (write: PageWrite) => void): void {
  pending = { step: stepShown(), key: keyShown(), write, put };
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
  const now = waiting() && pending;
  if (!now) return;
  pending = undefined;
  last = performance.now();
  try {
    now.put(now.write);
    countWrite();
  } catch {
    pending ??= now;
    timer = setTimeout(writeNow, AGAIN_MS);
  }
}

// Before React Router and AppView read the step the person went to: what waited was for the one they left, and goes in
// once they are there again.
window.addEventListener("popstate", () => {
  clearTimeout(timer);
  timer = undefined;
  left = pending ?? left;
  pending = undefined;
  if (!left || left.step !== stepShown() || left.key !== keyShown()) return;
  pending = left;
  left = undefined;
  writeNow();
}, { capture: true });
window.addEventListener("pagehide", writeNow);
