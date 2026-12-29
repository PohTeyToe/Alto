/**
 * A list read once and kept in memory until a write. People run the shell in several tabs, so a write clears it in
 * every tab over a BroadcastChannel (`alto-<name>`). `notify` also fires `alto:<name>-changed` in each tab, which onChange listens for.
 */
export function tabMemo<T>(name: string, read: () => Promise<T[]>) {
  const event = `alto:${name}-changed`;
  let cached: Promise<T[]> | undefined;
  let last: T[] | undefined;
  /**
   * How many writes this tab has heard of. A read begun before the latest one may hold old records, so it never answers
   * with its own items, nor with its own failure: its callers get a read made after that write, whether or not anyone
   * else has asked for one yet.
   */
  let writes = 0;
  const drop = () => {
    writes++;
    cached = undefined;
  };
  const fire = () => {
    if (typeof window !== "undefined") window.dispatchEvent(new Event(event));
  };
  const channel = typeof BroadcastChannel === "undefined" ? undefined : new BroadcastChannel(`alto-${name}`);
  channel?.addEventListener("message", (e: MessageEvent<{ notify: boolean }>) => {
    drop();
    if (e.data.notify) fire();
  });
  async function get(): Promise<T[]> {
    for (;;) {
      const at = writes;
      const reading = (cached ??= read());
      try {
        const items = await reading;
        if (at === writes) return (last = items).slice();
      } catch (error) {
        if (at === writes) {
          if (cached === reading) cached = undefined;
          throw error;
        }
      }
    }
  }
  return {
    get,
    /** The list as last read, for what shows at once and reads it again. */
    last: (): T[] | undefined => last,
    /** After a write no one needs telling about: every tab reads afresh next time. */
    invalidate() {
      drop();
      channel?.postMessage({ notify: false });
    },
    /** After a write the UI shows: every tab reads afresh and its onChange listeners run. */
    notify() {
      drop();
      channel?.postMessage({ notify: true });
      fire();
    },
    /** Who may see what of it changed, in this tab alone: its listeners run. */
    tell: fire,
    onChange(fn: () => void): () => void {
      window.addEventListener(event, fn);
      return () => window.removeEventListener(event, fn);
    },
  };
}
