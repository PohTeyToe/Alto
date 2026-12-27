// Work in flight that a page reload would cut off: an app's AI call, voice or dialog (tabs.ts holdAwake) and a bundle
// upload (cloud.ts). A dashboard upgrade waits for it (pwa.ts). Activity, which work starting is too, as is an app's
// frame waking or opening (tabs.ts), takes back this tab's agreement to an upgrade.

let count = 0;
const listeners = new Set<() => void>();

/** Something here started that a reload would cut into: an app frame waking or opening, or work (startWork). */
export function noteActivity(): void {
  for (const fn of listeners) fn();
}

/** Counts work from now until the returned function is called (once). */
export function startWork(): () => void {
  count++;
  noteActivity();
  let done = false;
  return () => {
    if (done) return;
    done = true;
    count--;
  };
}

export const workInFlight = (): boolean => count > 0;

/** What ends a recording as its app's own Stop does (capabilities/voice.ts, once its code is here): whether there was one. */
let finishRecording = () => false;
export const setFinishRecording = (fn: () => boolean) => void (finishRecording = fn);
export const finishRecordings = (): boolean => finishRecording();

/** Calls `fn` on each activity (noteActivity). */
export function onActivity(fn: () => void): void {
  listeners.add(fn);
}
