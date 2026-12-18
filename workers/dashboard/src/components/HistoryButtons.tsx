import { useEffect, useState, useSyncExternalStore } from "react";
import { useLocation, useNavigationType } from "react-router";
import { isStandalone } from "../lib/pwa";
import { IconButton } from "./Button";

/** The Navigation API (Chromium, Safari 26.2, Firefox 147): what this page's history can do, from the browser itself. */
type Nav = EventTarget & { canGoBack: boolean; canGoForward: boolean };
const nav = (window as Window & { navigation?: Nav }).navigation;

/** isStandalone's display mode changing (a window moved into or out of the installed app). */
const onDisplayMode = (changed: () => void) => {
  const query = matchMedia("(display-mode: standalone)");
  query.addEventListener("change", changed);
  return () => query.removeEventListener("change", changed);
};

/** Back and Forward, before Home: the browser's own, for an installed Alto that has no browser around it. */
export function HistoryButtons() {
  const installed = useSyncExternalStore(onDisplayMode, isStandalone);
  const can = useCan();
  if (!installed) return null;
  return (
    <div className="float-bar history-bar">
      <IconButton label="Back" tip="Back" icon="arrow-left-01" disabled={!can.back} onClick={() => window.history.back()} />
      <IconButton label="Forward" tip="Forward" icon="arrow-right-01" disabled={!can.forward} onClick={() => window.history.forward()} />
    </div>
  );
}

const read = () => ({ back: nav?.canGoBack ?? false, forward: nav?.canGoForward ?? false });

/**
 * Whether Back and Forward go anywhere: the browser's answer (navigation.canGoBack, canGoForward), as it stands after
 * a reload too. Without the Navigation API, the router's step number (history.state.idx) and the furthest one seen,
 * kept for the tab in sessionStorage so a reload keeps it.
 */
function useCan(): { back: boolean; forward: boolean } {
  const [can, setCan] = useState(read);
  useEffect(() => {
    if (!nav) return;
    const update = () => setCan(read());
    update();
    nav.addEventListener("currententrychange", update);
    return () => nav.removeEventListener("currententrychange", update);
  }, []);
  const old = useOldCan(!nav);
  return nav ? can : old;
}

const FURTHEST = "appos:history-furthest"; // stored under its name from before the Alto rename, so it stays
/**
 * Whether the furthest step kept is this tab's history still: only once this page has written it, or after a reload or
 * Back/Forward into the page. A fresh load (a link, a sign-in's redirect back) starts over, as its history does.
 */
let keptIsOurs = ["reload", "back_forward"].includes((performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined)?.type ?? "");

function useOldCan(on: boolean): { back: boolean; forward: boolean } {
  const { key } = useLocation();
  const type = useNavigationType();
  const [at, setAt] = useState({ idx: 0, furthest: 0 });
  // After the step lands: the router writes history.state only once it has rendered the new place. A push drops the
  // steps after it, as the browser does.
  useEffect(() => {
    if (!on) return;
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    let furthest = idx;
    try {
      if (type !== "PUSH" && keptIsOurs) furthest = Math.max(idx, Number(sessionStorage.getItem(FURTHEST)) || 0);
      keptIsOurs = true;
      sessionStorage.setItem(FURTHEST, String(furthest));
    } catch {
      // Storage blocked: only this page load's steps.
    }
    setAt({ idx, furthest });
  }, [on, key, type]);
  return { back: at.idx > 0, forward: at.idx < at.furthest };
}
