// One resource of the person's appOS account at /api/cloud/<prefix> (their AI, their connections): its calls, and its
// summary, read once per page and again when asked, with listeners for each new read. Null signed out.
import { loadAccount } from "./cloud";

export const signedIn = async (): Promise<boolean> => (await loadAccount()).status === "signed-in";

export function accountResource<T>(prefix: string) {
  const call = (path: string, init: RequestInit = {}): Promise<Response> =>
    fetch(`/api/cloud/${prefix}${path}`, {
      credentials: "same-origin",
      cache: "no-store",
      ...init,
      headers: init.body ? { "content-type": "application/json" } : undefined,
    });
  let cached: T | null | undefined;
  const listeners = new Set<() => void>();
  return {
    call,
    onChanged(fn: () => void): () => void {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    async load(force = false): Promise<T | null> {
      if (cached !== undefined && !force) return cached;
      if (!(await signedIn())) return (cached = null);
      const res = await call("").catch(() => undefined);
      cached = res?.ok ? ((await res.json()) as T) : null;
      listeners.forEach((fn) => fn());
      return cached;
    },
  };
}
