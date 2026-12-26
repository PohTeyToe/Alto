// The app Chat is making, beside the conversation it is made in (Layout.tsx draftBeside): the app running, its code and its
// logs, a tab each, with what can be done to it in More. On a wide screen it has the right half, as the side window does
// (AppView.tsx SideWindow). A narrower one has room for one of them, so Chat is the first of the tabs. The app runs on
// whichever shows, since the assistant reads what it logs.
import { Strip, type StripItem } from "alto-ui/kit/strip";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { MenuItem } from "../components/Menu";
import { activeLook, appPane, devCount, devLook } from "../components/looks";
import { say } from "../lib/say";
import { closeSide } from "../lib/windows";
import { DevCode, DevLogs, DevPreview, Tool, useDevApp, useDraftMenu, useLogs } from "./DevWorkspace";

export type DraftView = "chat" | "preview" | "code" | "logs";

/** `tab`: the assistant's, whose pane gives it room. */
export function DraftBeside({ id, tab, wide, view, onView }: { id: string; tab: string; wide: boolean; view: DraftView; onView: (view: DraftView) => void }) {
  const [app, setApp] = useDevApp(id);
  const navigate = useNavigate();
  const [restart, setRestart] = useState(0);
  const flush = useRef<() => Promise<void>>(async () => {});
  const logs = useLogs(id);
  const menu = useDraftMenu({ app: app ?? undefined, flush, onStatus: say, onGone: closeSide });
  // Deleted, here or elsewhere, or a link to one made in another browser.
  useEffect(() => {
    if (app === null) closeSide();
  }, [app]);
  if (!app) return null;

  const shown = wide && view === "chat" ? "preview" : view;
  const errors = logs.filter((l) => l.level === "error").length;
  const tabs: StripItem[] = [
    ...(wide ? [] : [{ id: "chat", body: "Chat", fixed: true }]),
    { id: "preview", body: "Preview", fixed: true },
    { id: "code", body: "Code", fixed: true },
    { id: "logs", body: errors ? <>Logs <span className={devCount}>{errors}</span></> : "Logs", fixed: true },
  ];
  return (
    <div
      className={`draft-beside ${devLook} absolute inset-y-0 right-0 z-1 flex flex-col group-data-all-tabs/main:hidden! ${wide ? "left-1/2 border-l border-l-border" : `left-0 ${shown === "chat" ? "bottom-auto" : ""}`}`}
      role="region"
      aria-label={app.name}
    >
      <style>{`.app-host .app-pane[data-app-id="${CSS.escape(tab)}"]{${wide ? "right:50%" : "top:44px"}}`}</style>
      <div className="flex-none flex items-center gap-1 h-11 px-2 border-b border-b-border bg-background">
        <Strip label={app.name} tabs={tabs} value={shown} onChange={(tab) => onView(tab as DraftView)} named />
        <Tool icon="refresh" label="Reload" onClick={() => setRestart((n) => n + 1)} />
        <Tool icon="more-horizontal" label={`More for ${app.name}`} aria-haspopup="menu" aria-expanded={menu.isOpen} onClick={(e) => menu.toggle(e.currentTarget)} />
        <Tool icon="cancel-01" label="Close" onClick={closeSide} />
      </div>
      <div className={shown === "chat" ? "" : "relative flex-1 min-h-0"}>
        <div className={`${appPane}${shown === "preview" ? ` ${activeLook}` : ""}`} inert={shown !== "preview"}>
          <DevPreview key={id} app={app} restart={restart} />
        </div>
        {shown === "code" && (
          <div className={`${appPane} ${activeLook} [&_.dev-code]:border-t-0`}>
            <DevCode key={id} app={app} flush={flush} onApp={setApp} />
          </div>
        )}
        {shown === "logs" && (
          <div className={`${appPane} ${activeLook}`}>
            <DevLogs logs={logs} />
          </div>
        )}
      </div>
      {menu.element(<MenuItem icon="arrow-up-right-01" onClick={() => navigate(`/dev/${id}`)}>Open in Dev</MenuItem>)}
    </div>
  );
}
