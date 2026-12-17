import { useEffect, useState } from "react";
import { useLocation, useNavigationType } from "react-router";
import { IconButton } from "./Button";

// How far Forward goes: the furthest step of this page's history the shell has seen. A new step (a push) drops the ones
// after it, as the browser does. The router numbers its steps in history.state.idx.
let furthest = 0;

/** Back and Forward, before Home: the browser's own, for an installed appOS that has no browser around it. */
export function HistoryButtons() {
  const { key } = useLocation();
  const type = useNavigationType();
  const [at, setAt] = useState({ idx: 0, furthest: 0 });
  // After the step lands: the router writes history.state only once it has rendered the new place.
  useEffect(() => {
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    furthest = type === "PUSH" ? idx : Math.max(furthest, idx);
    setAt({ idx, furthest });
  }, [key, type]);
  return (
    <div className="float-bar history-bar">
      <IconButton label="Back" tip="Back" icon="arrow-left-01" disabled={at.idx <= 0} onClick={() => window.history.back()} />
      <IconButton label="Forward" tip="Forward" icon="arrow-right-01" disabled={at.idx >= at.furthest} onClick={() => window.history.forward()} />
    </div>
  );
}
