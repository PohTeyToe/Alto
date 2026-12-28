// State that is still there after a reload, in this browser. A sealed page may keep nothing: there it lasts until it closes.
// In an Alto app, keep it in the file instead: what a browser holds for an app is only a copy, and Safari clears it.
import { useEffect, useRef, useState } from "react";

/** useState, kept by `name`. Without a name it is only useState: for what an app keeps itself. */
export function useKept<T>(name: string | undefined, start: T) {
  const [value, setValue] = useState(start);
  const first = useRef(start);
  // After the first draw, as a server has nothing kept.
  useEffect(() => {
    try {
      const was = name && localStorage.getItem(name);
      if (was) setValue(JSON.parse(was) as T);
    } catch {
      // Nothing was kept, or it can't be read.
    }
  }, [name]);
  useEffect(() => {
    if (!name || value === first.current) return;
    try {
      localStorage.setItem(name, JSON.stringify(value));
    } catch {
      // It lasts until the page closes.
    }
  }, [name, value]);
  return [value, setValue] as const;
}
