import { Link } from "react-router";
import { closeTab } from "./tabs";
import { NEW_TAB_ID, isStartId } from "./tab-ids";
import { ErrorBoundary, GONE, IfGone, errorText } from "../../components/error-boundary";
import { StartPane } from "../../apps/start/start-pane";
import { NewTabPane } from "./new-tab-pane";
import { ghostButton } from "../../components/button";
import { appMessage, activeLook, appPane } from "../../components/looks";
import { type PaneProps, AppPane } from "./app-pane";

/** One tab's pane; one that fails to render says so in its place, and the rest of the shell runs on. */
export function TabPane(props: PaneProps) {
  const { id, active, side } = props;
  return (
    <ErrorBoundary
      fallback={(error, reset) => (
        <div className={`${appPane}${active ? ` ${activeLook}` : ""}${side ? " side" : ""}`} data-app-id={id} inert={!active}>
          <div className={appMessage} role="alert">
            <h2>This tab stopped</h2>
            <IfGone error={error} gone={GONE}>
              <p>{errorText(error)}</p>
              <button onClick={reset}>Open again</button>
            </IfGone>
            <Link className={ghostButton} to="/" onClick={() => closeTab(id)}>
              Close tab
            </Link>
          </div>
        </div>
      )}
    >
      <Pane {...props} />
    </ErrorBoundary>
  );
}

function Pane({ id, active, side, behind, reopens }: PaneProps) {
  return id === NEW_TAB_ID ? (
    <NewTabPane active={active} side={side} />
  ) : isStartId(id) ? (
    <StartPane id={id} active={active} side={side} />
  ) : (
    <AppPane id={id} active={active} side={side} behind={behind} reopens={reopens} />
  );
}
