import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * What floats over the page while `show`: it comes in (styles.css, .floats) and, a little quicker, goes the way it
 * came, showing as it goes what it showed last. `children` is asked only while it shows.
 */
export function Float({ show, children }: { show: boolean; children: () => ReactNode }) {
  const last = useRef<ReactNode>(null);
  const [here, setHere] = useState(show);
  if (show) last.current = children();
  if (show && !here) setHere(true);
  useEffect(() => {
    if (show) return;
    const gone = setTimeout(() => setHere(false), 80);
    return () => clearTimeout(gone);
  }, [show]);
  return here ? (
    <div className="float" data-leaving={!show || undefined} inert={!show}>
      {last.current}
    </div>
  ) : null;
}
