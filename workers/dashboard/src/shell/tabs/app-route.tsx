import { lazy, useLayoutEffect } from "react";
import { useLocation, useParams } from "react-router";
import { markOpened } from "../../files/opening/pane-record";
import { parseLiveWorkerId } from "../../../../../packages/protocol/src/live-workers";
import { openTab } from "./tabs";
import { opened } from "./opening";
import { stepTo } from "../../apps/start/become";

const LiveWorkerOpen = lazy(() => import("../../pages/live-worker-open").then((m) => ({ default: m.LiveWorkerOpen })));

/** The /apps/:id route: selects (or opens) that live file's tab. `id` is a
 * live file id; an app's first live file has the app's id, so links from before
 * live files still open. A LiveWorker id (a host's file, as `alto host new` prints its link) opens that file
 * (LiveWorkerOpen). The app itself runs in AppHost, outside the routes. */
export function AppRoute({ tab }: { tab?: string } = {}) {
  const params = useParams();
  const id = tab ?? params.id;
  if (!tab && id && parseLiveWorkerId(id)) {
    const rest = params["*"];
    return <LiveWorkerOpen key={id} id={id} page={rest ? `/${rest}` : undefined} />;
  }
  return <TabRoute id={id} />;
}

function TabRoute({ id }: { id?: string }) {
  const { state } = useLocation();
  // Before the route paints: its tab shows in the same frame as its pane.
  useLayoutEffect(() => {
    if (!id) return;
    stepTo(id, state);
    openTab(id);
    // Its pane, if it opened behind what showed (src/shell/tabs/opening.ts), is the tab's now.
    opened(id);
    markOpened(id);
    // The state of the step that came to it; what it says later is the app's pages (showInUrl).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  return null;
}
