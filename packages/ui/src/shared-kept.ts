import { useEffect, useRef, useState } from "react";

/** A document kept in this browser under one localStorage key, as every window that has it open shares it. */
export interface Kept<S> {
  state(): S;
  /** Takes what other windows wrote since; whether anything changed. */
  sync(): boolean;
  /** Changes it: `make` is laid over what is kept now, never over what this window last saw. Whether the browser kept it. */
  change(make: (state: S) => S): boolean;
}

/**
 * `read` makes a state of the kept text, given the state here (so what is unchanged can stay the same objects); undefined
 * for a text that isn't one. `first`: the document while nothing is kept.
 *
 * Every window writes the whole text, so each reads it again right before it writes: a write from what a window last saw
 * would take out what another added since. What this browser had no room for stays in this window, laid over each newer
 * text, and is written with the next change that fits. Two windows that write within the same few milliseconds, faster
 * than the browser tells one of the other, still end with the later one's.
 */
export function keptDocument<S>(key: string, read: (text: string, was: S | undefined) => S | undefined, first: () => S, storage: Pick<Storage, "getItem" | "setItem"> = localStorage): Kept<S> {
  const get = () => {
    try {
      return storage.getItem(key);
    } catch {
      return null;
    }
  };
  let text = get();
  let state = (text === null ? undefined : read(text, undefined)) ?? first();
  /** Changes this browser hasn't kept: they are only here. */
  let owed: ((state: S) => S)[] = [];
  const sync = () => {
    const now = get();
    if (now === text) return false;
    text = now;
    // Gone (moved into a file, say) or not one: what is here stays.
    const theirs = now === null ? undefined : read(now, state);
    if (theirs === undefined) return false;
    state = owed.reduce<S>((s, make) => make(s), theirs);
    return true;
  };
  return {
    state: () => state,
    sync,
    change(make) {
      sync();
      state = make(state);
      owed.push(make);
      const made = JSON.stringify(state);
      try {
        storage.setItem(key, made);
      } catch {
        return false;
      }
      text = made;
      owed = [];
      return true;
    },
  };
}

/** `next`, with each item that is as it was in `was` the same object, so only what changed is drawn again. */
export function sameItems<T extends { id: string }>(next: T[], was: readonly T[] = []): T[] {
  const old = new Map(was.map((item) => [item.id, item]));
  return next.map((item) => {
    const had = old.get(item.id);
    return had && JSON.stringify(had) === JSON.stringify(item) ? had : item;
  });
}

/** keptDocument in a page: what another window writes shows here as it is written. */
export function useKept<S>(key: string, read: (text: string, was: S | undefined) => S | undefined, first: () => S): [S, (make: (state: S) => S) => boolean] {
  const doc = useRef<Kept<S>>(undefined);
  doc.current ??= keptDocument(key, read, first);
  const [state, setState] = useState(doc.current.state);
  const [change] = useState(() => (make: (state: S) => S) => {
    const kept = doc.current!.change(make);
    setState(() => doc.current!.state());
    return kept;
  });
  useEffect(() => {
    const look = () => doc.current!.sync() && setState(() => doc.current!.state());
    const heard = (e: StorageEvent) => (e.key === key || e.key === null) && look();
    addEventListener("storage", heard);
    // A page the browser had put to sleep heard nothing meanwhile.
    document.addEventListener("visibilitychange", look);
    look();
    return () => {
      removeEventListener("storage", heard);
      document.removeEventListener("visibilitychange", look);
    };
  }, [key]);
  return [state, change];
}
