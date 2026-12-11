import { useCallback, useSyncExternalStore } from "react";

/**
 * Whether a media query matches, kept current as it changes.
 *
 * The host's color scheme is this page's prefers-color-scheme, so app.css styles the first paint right with the media
 * query, and `useMatchMedia("(prefers-color-scheme: dark)")` reads the same query, which fires "change" when the host
 * switches: no flash on load.
 */
export function useMatchMedia(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const media = matchMedia(query);
      media.addEventListener("change", onChange);
      return () => media.removeEventListener("change", onChange);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => matchMedia(query).matches);
}
