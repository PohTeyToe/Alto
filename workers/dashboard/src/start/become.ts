// A start page or the new tab's page becoming what was picked on it (StartPane.tsx, NewTabPane.tsx): the same tab, in its
// place in the strip, and a step of its own in the history, so Back is the page again and Forward what was picked.
import type { NavigateFunction } from "react-router";
import { tabAt } from "../lib/file-addresses";
import { appUrl } from "../lib/app-url";
import type { OpenAt } from "../lib/opening";
import { markOpenStart } from "../lib/sandbox";
import { getTabs, isHeld, replaceTab } from "../lib/tabs";
import { renameScreen } from "../lib/windows";

/** What the two steps say of each other, in their state: the page's, the tab it became, and whether that was open already (`own`); that tab's, the page it was. */
type Step = { became?: string; own?: boolean; was?: string } | null;

/** Whether something was picked already on the page this step of the history is, so Back came to it. */
export const pickedHere = (state: unknown): boolean => !!(state as Step)?.became;

/**
 * Tab `from` becomes tab `at`: its place in the strip, the side window, the URL. `skip`: the page opened it by itself,
 * the person saw nothing of it, so Back goes past it. `at` may name a page of its app, as openAt has it.
 */
export function become(from: string, at: string | OpenAt, navigate: NavigateFunction, skip = false): void {
  const { id: to, path } = typeof at === "string" ? { id: at, path: undefined } : at;
  const url = path === undefined ? `/apps/${to}` : appUrl(to, path);
  // One that had a tab of its own keeps it: Back opens the page beside it, and Forward closes the page again.
  const own = getTabs().includes(to);
  markOpenStart();
  renameScreen(from, to);
  replaceTab(from, to);
  if (tabAt(window.location.pathname)?.id !== from) return;
  if (skip) return void navigate(url, { replace: true });
  const kept = window.history.state as { usr?: object } | null;
  // No render: React Router reads it on Back.
  window.history.replaceState({ ...kept, usr: { ...kept?.usr, became: to, own } }, "");
  navigate(url, { state: { was: from } });
}

/** The page Back opened beside the tab it became, until Forward. */
let beside: string | undefined;

/** Back or Forward came to tab `id`, closed since: it takes the place of the tab it became, or was. One with work still in flight stays open beside it. */
export function stepTo(id: string, state: unknown): void {
  const { became, was, own } = (state as Step) ?? {};
  const tabs = getTabs();
  if (became && tabs.includes(became) && !tabs.includes(id)) {
    if (own || isHeld(became)) beside = id;
    else replaceTab(became, id);
  } else if (was && tabs.includes(was) && (!tabs.includes(id) || beside === was)) replaceTab(was, id);
}
