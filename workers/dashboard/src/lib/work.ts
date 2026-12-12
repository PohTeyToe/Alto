// Work in flight that a page reload would cut off: an app's AI call, voice or dialog (tabs.ts holdAwake) and a bundle
// upload (cloud.ts). A dashboard upgrade waits for it, and work that starts takes back this tab's agreement (pwa.ts).

let count = 0;
const starts = new Set<() => void>();

/** Counts work from now until the returned function is called (once). */
export function startWork(): () => void {
  count++;
  for (const fn of starts) fn();
  let done = false;
  return () => {
    if (done) return;
    done = true;
    count--;
  };
}

export const workInFlight = (): boolean => count > 0;

/** Calls `fn` whenever work starts. */
export function onWorkStart(fn: () => void): void {
  starts.add(fn);
}
