import { useEffect, useState } from "react";

/** How long a yes waits after it shows, so a click or key meant for the app can't answer it. */
const YES_DELAY_MS = 600;

/** False until YES_DELAY_MS after the component shows: a question's yes, or Settings' Allow. */
export function useArmed(): boolean {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setArmed(true), YES_DELAY_MS);
    return () => clearTimeout(t);
  }, []);
  return armed;
}
