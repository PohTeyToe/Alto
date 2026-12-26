// A press that adds something, tried again after the connection ended, adds it once. Each try carries one id until the
// file answers, and the file takes an id once (alto-ui/once-host, or an id of what is added). Statewire (0.38.1) keeps a
// command that never left and would send it once connected again, though the page said it failed: that one is taken back.
import { useCallback, useEffect, useRef, useState } from "react";
import { carriedOut } from "./error-text";
import { keep, kept } from "./kept";

/** useStatewire's `outbox`, the part read here: this package has no Statewire of its own. */
interface Outbox {
  entries: readonly { id: string; command: { params: readonly unknown[] } }[];
  remove(id: string): void;
}

/** How long an id kept past its page is still the same try: well under what the file remembers. */
const KEEP_MS = 86_400_000;

/** What to say where nobody knows whether it was done, and doing it again is safe. */
export const TRY_AGAIN = "This wasn't confirmed, as the connection ended. Try again once it is back: it is done only once.";

/**
 * Sends what `key` names (a box, a dialog) with an id that stays the same from try to try, until the file answers it, or
 * refuses it. `id` is a parameter of the command. Where the connection ended first, it throws TRY_AGAIN. `keepId`: the id
 * outlives the page for a day, as what the person wrote in that box does (alto-ui/kept).
 */
export function useOnce(outbox: Outbox, { keepId = false } = {}) {
  const ids = useRef(new Map<string, string>()).current;
  /** The ids of tries that failed: what waits with one is taken back, as soon as the outbox lists it. */
  const failed = useRef(new Set<string>()).current;
  const [, again] = useState(0);
  useEffect(() => {
    for (const entry of outbox.entries) {
      if (!entry.command.params.some((p) => failed.has(p as string))) continue;
      try {
        outbox.remove(entry.id);
      } catch {
        // On its way: the file takes its id once.
      }
    }
  });
  return useCallback(async <T>(key: string, send: (id: string) => Promise<T>): Promise<T> => {
    const name = `once:${key}`;
    const before = keepId ? kept<{ id: string; at: number }>(name) : undefined;
    const id = ids.get(key) ?? (before && before.at > Date.now() - KEEP_MS ? before.id : undefined) ?? crypto.randomUUID();
    const note = (id?: string) => {
      if (id) ids.set(key, id);
      else ids.delete(key);
      if (keepId) keep(name, id && { id, at: Date.now() }, "now");
    };
    note(id);
    failed.delete(id);
    try {
      const answer = await send(id);
      note();
      return answer;
    } catch (e) {
      if (!carriedOut(e)) {
        note();
        throw e;
      }
      failed.add(id);
      again((n) => n + 1);
      throw new Error(TRY_AGAIN, { cause: e });
    }
  }, [ids, failed, keepId]);
}
