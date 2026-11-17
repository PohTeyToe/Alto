import { useRef } from "react";

/** How long a row counts as just arrived: about as long as its entrance takes. */
const ARRIVING_MS = 600;

/**
 * Which keys showed up just now, for easing rows in as the conversation adds them. Whatever is there on the first
 * render was already there, so opening a session does not animate its whole history.
 */
export function useArrivals(keys: readonly string[]) {
  const firstSeen = useRef<Map<string, number> | null>(null);
  const now = Date.now();
  firstSeen.current ??= new Map(keys.map((key) => [key, 0]));
  for (const key of keys) if (!firstSeen.current.has(key)) firstSeen.current.set(key, now);
  return (key: string) => now - (firstSeen.current!.get(key) ?? 0) < ARRIVING_MS;
}

/** A row that just arrived fades in and rises a few pixels; nothing moves for people who prefer reduced motion. */
export const ARRIVING = "animate-in fade-in slide-in-from-bottom-1 duration-500 ease-out motion-reduce:animate-none";
