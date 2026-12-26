// A press that adds something, tried again after the connection ended, adds it once. Each try carries one id until the
// file answers, and the file takes an id once (alto-ui/once-host, or an id of what is added). Statewire (0.38.1) keeps a
// command that never left and would send it once connected again, though the page said it failed: that one is taken back.
import { useCallback, useEffect, useRef, useState } from "react";
import { carriedOut, refusedAs } from "./error-text";
import { keep, kept } from "./kept";
import { ONCE_MS } from "./once-host";

/** useStatewire's `outbox`, the part read here: this package has no Statewire of its own. */
interface Outbox {
  entries: readonly { id: string; command: { params: readonly unknown[] } }[];
  remove(id: string): void;
}

/** An id, and when it was first sent. */
type Try = { id: string; at: number };

/** What to say where nobody knows whether it was done, and doing it again is safe. */
export const TRY_AGAIN = "This wasn't confirmed, as the connection ended. Try again once it is back: it is done only once.";

/**
 * Sends what `key` names (a box, a dialog) with an id that stays the same from try to try, until the file answers it, or
 * refuses it as "already": done, with something else in it. Refused for another reason, nothing was done now, but an
 * earlier try may have been, so the id stays. `id` is a parameter of the command. Where the connection ended first, it
 * throws TRY_AGAIN. `keepId`: the id outlives the page, as what the person wrote in that box does (alto-ui/kept).
 */
export function useOnce(outbox: Outbox, { keepId = false } = {}) {
  const ids = useRef(new Map<string, Try>()).current;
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
    const before = ids.get(key) ?? (keepId ? kept<Try>(name) : undefined);
    const now = before && before.at > Date.now() - ONCE_MS ? before : { id: crypto.randomUUID(), at: Date.now() };
    const { id } = now;
    ids.set(key, now);
    if (keepId) keep(name, now, "now");
    const over = () => {
      ids.delete(key);
      if (keepId) keep(name, undefined);
    };
    failed.delete(id);
    try {
      const answer = await send(id);
      over();
      return answer;
    } catch (e) {
      if (refusedAs(e) === "already") over();
      if (!carriedOut(e)) throw e;
      failed.add(id);
      again((n) => n + 1);
      throw new Error(TRY_AGAIN, { cause: e });
    }
  }, [ids, failed, keepId]);
}
