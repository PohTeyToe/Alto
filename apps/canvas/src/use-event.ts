import { useCallback, useRef } from "react";

/** A function that stays the same one, and calls the newest `fn`: for a listener put on once, and for what a memo is given. */
export function useEvent<A extends unknown[], T>(fn: (...args: A) => T): (...args: A) => T {
  const latest = useRef(fn);
  latest.current = fn;
  return useCallback((...args: A) => latest.current(...args), []);
}
