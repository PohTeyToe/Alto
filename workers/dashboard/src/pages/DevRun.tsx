// /dev/run#<port>.<key>: an app `alto dev` serves on this computer, in dev mode (src/lib/dev-run.ts). The link it
// prints is the only way in. A click connects, since the bridge to alto dev is a window a browser opens only for one.
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { Icon } from "../components/Icon";
import { connect, devRunState, onDevRun, openLink, parseDevLink, type DevRunState } from "../lib/dev-run";
import { frameAllowFor, grantsOf } from "../lib/permissions";
import { launch } from "../lib/sandbox";

export function DevRun() {
  // The link's key leaves the address bar at once (history, a shared screen); the tab keeps it for a reload.
  useLayoutEffect(() => {
    const given = parseDevLink(window.location.hash);
    if (window.location.hash) history.replaceState(history.state, "", window.location.pathname);
    if (given) openLink(given);
  }, []);
  const state = useSyncExternalStore(onDevRun, devRunState);
  if (!state.link) {
    return (
      <div className="dev-run">
        <div className="app-message">
          <h2>Open the link alto dev printed</h2>
          <p>
            Run <code>alto dev &lt;folder&gt;</code> in the app&apos;s folder. It prints a link that opens the app here in dev
            mode, while it runs.
          </p>
        </div>
      </div>
    );
  }
  return (
    <div className="dev-run">
      {state.app && <DevBar state={state} />}
      {state.app ? <DevFrame key={state.app.bundleId} state={state} /> : <Connect state={state} />}
    </div>
  );
}

/** Before a build runs: the button that opens the bridge, and what stands in the way. */
function Connect({ state }: { state: DevRunState }) {
  const port = state.link!.port;
  const [heading, text] =
    state.status === "connecting"
      ? ["Connecting to alto dev…", "Alto opened a small window to alto dev on this computer. Keep it open while you work: it brings each build here."]
      : state.status === "blocked"
        ? ["The browser blocked Alto's window", "Alto reaches alto dev through a small window of its own. Allow pop-ups for this site, then connect again."]
        : state.status === "unreachable"
          ? ["alto dev isn't running for this link", `Nothing answered on port ${port}. Run alto dev <folder> again and open the link it prints.`]
          : state.status === "refused"
            ? ["This isn't alto dev's link", `alto dev on port ${port} runs with another link. Open the link it printed.`]
            : ["Open this app in dev mode", "alto dev serves it from this computer. Alto opens a small window to alto dev, which brings each build here. Keep it open while you work."];
  return (
    <div className="app-message">
      <h2>{heading}</h2>
      <p>{text}</p>
      {state.problem && <p role="alert">{state.problem}</p>}
      {state.status !== "connecting" && (
        <button type="button" onClick={connect}>
          {state.status === "idle" ? "Connect to alto dev" : "Connect again"}
        </button>
      )}
    </div>
  );
}

/** Over the running build: that it is dev mode, and whether alto dev still serves it. */
function DevBar({ state }: { state: DevRunState }) {
  const port = state.link!.port;
  const said =
    state.status === "stopped"
      ? "alto dev stopped. This picks up again when it runs."
      : state.status === "closed"
        ? "The alto dev window closed, so new builds don't come here."
        : state.status === "connecting"
          ? "Connecting to alto dev…"
          : `alto dev on this computer, port ${port}`;
  return (
    <div className="dev-run-bar" role="status">
      <Icon name="computer" size={14} />
      <span className="dev-run-kind">Dev</span>
      <span className="dev-run-name">{state.app!.name}</span>
      <span className={`dev-run-said${state.problem ? " problem" : ""}`} title={state.problem ?? said}>
        {state.problem ? `${state.problem} The last good build runs.` : said}
      </span>
      {(state.status === "closed" || state.status === "unreachable" || state.status === "blocked") && (
        <button type="button" className="ghost" onClick={connect}>
          Connect again
        </button>
      )}
    </div>
  );
}

/** The build that runs, in the ordinary sandbox under its did:key; a new build reloads it on the page it was on. */
function DevFrame({ state }: { state: DevRunState }) {
  const app = state.app!;
  const frame = useRef<HTMLIFrameElement>(null);
  const at = useRef<string | undefined>(undefined);
  const [loaded, setLoaded] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    const iframe = frame.current;
    if (!iframe) return;
    setLoaded(false);
    setProblem(null);
    let cancelled = false;
    let stop: (() => void) | undefined;
    void grantsOf(app.bundleId).then((grants) => {
      if (cancelled) return;
      iframe.allow = frameAllowFor(app.permissions, grants, app.apis);
      stop = launch(
        iframe,
        app,
        {
          onError: setProblem,
          onAppLoaded: () => setLoaded(true),
          onHide: () => setLoaded(false),
          onLocation: (path) => {
            at.current = path;
          },
        },
        { startPath: at.current, persist: false },
      );
    });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [app]);
  return (
    <div className="app-stage">
      {problem && (
        <div className="app-message" role="alert">
          <h2>{app.name} can&apos;t open</h2>
          <p>{problem}</p>
        </div>
      )}
      <iframe
        ref={frame}
        // The app's page never learns this page's address from its referrer (AUI-856).
        referrerPolicy="no-referrer"
        className={`app-frame${loaded && !problem ? " loaded" : ""}`}
        title={app.name}
      />
    </div>
  );
}
