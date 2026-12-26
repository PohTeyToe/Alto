// The app whose info is beside Explore, the app (components/StoreInfo.tsx). Explore names it by its DID (sandbox.ts
// alto:store-show), and hears no more than whose is open, as the panel closes or goes on to another app.
export interface StoreShown {
  /** The tab Explore is in. */
  tab: string;
  did: string;
}

let shown: StoreShown | undefined;
const listeners = new Set<() => void>();

export const storeShown = () => shown;

export function showInStore(next: StoreShown | undefined) {
  shown = next;
  for (const fn of listeners) fn();
}

export function onStoreShown(fn: () => void) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}
