import { useNavigate } from "react-router";
import { useTabInfo } from "../tabs/tabs";
import { closeSide, sideBack, sideForward, useWindows } from "./windows";
import { can } from "./wm";
import { ghostButton } from "../../components/button";
import { TabName } from "../../components/file-name";

/**
 * The side window's place and its bar: the two panes share the width, and
 * the bar has back and forward (the side window's own stack), "open in the
 * main window" and close. The panes stay where AppHost mounted them, so no
 * frame reloads when a file moves beside or back.
 */
export function SideWindow({ id }: { id: string }) {
  const navigate = useNavigate();
  const info = useTabInfo(id);
  const steps = can(useWindows(), "side");
  const pane = `.app-host .app-pane[data-app-id="${CSS.escape(id)}"]`;
  return (
    <>
      <style>{`${pane}{left:50%;top:33px;border-left:1px solid var(--border)}.app-host .app-pane.active:not([data-app-id="${CSS.escape(id)}"]){right:50%}`}</style>
      {/* The side window's bar, over its pane. */}
      <div className="side-bar group-data-all-tabs/main:hidden! absolute top-0 right-0 left-1/2 h-[33px] flex items-center gap-0.5 py-0 px-1.5 bg-background border-b border-b-border border-l border-l-border" data-side-window={id}>
        <button className={ghostButton} aria-label="Back" title="Back" disabled={!steps.back} onClick={sideBack}>
          ←
        </button>
        <button className={ghostButton} aria-label="Forward" title="Forward" disabled={!steps.forward} onClick={sideForward}>
          →
        </button>
        <span className="side-bar-name flex-1 min-w-0 py-0 px-1.5 overflow-hidden text-ellipsis whitespace-nowrap text-ui text-muted-foreground"><TabName info={info} /></span>
        <button className={ghostButton} title="Open in the main window" onClick={() => navigate(`/apps/${id}`)}>
          Open here
        </button>
        <button className={ghostButton} aria-label="Close the side window" title="Close" onClick={closeSide}>
          ✕
        </button>
      </div>
    </>
  );
}
