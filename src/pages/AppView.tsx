import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router";
import { getApp, onAppsChanged, sourceLabel, type InstalledApp } from "../lib/apps";
import { launch, sandboxOrigin, type OpenTiming } from "../lib/sandbox";

export function AppView() {
  const { id } = useParams();
  const [app, setApp] = useState<InstalledApp | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [generation, setGeneration] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [timing, setTiming] = useState<OpenTiming | null>(null);
  const frame = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    if (!id) return;
    getApp(id).then((a) => setApp(a ?? null), (e: Error) => setError(e.message));
    // A push or promote can replace the bundle while the app is open: reload.
    return onAppsChanged(() => {
      void getApp(id).then((a) =>
        setApp((current) => (current && a && current.hash === a.hash ? current : (a ?? null))),
      );
    });
  }, [id]);

  useEffect(() => {
    if (!app || !frame.current) return;
    setError(null);
    setLoaded(false);
    setTiming(null);
    return launch(frame.current, app, {
      onError: setError,
      onAppLoaded: (t) => {
        setTiming(t);
        setLoaded(true);
      },
      onHide: () => setLoaded(false),
    });
  }, [app, generation]);

  if (app === null) {
    return (
      <div className="page">
        <p className="muted">App not found. <Link to="/">Back to Dashboard</Link></p>
      </div>
    );
  }

  return (
    <div className="app-view">
      <div className="app-bar">
        <Link to="/" className="ghost">
          ← Apps
        </Link>
        <span className="app-name">{app?.name ?? "…"}</span>
        {app && (
          <code
            className="muted app-source"
            title={[
              `Sandbox: ${sandboxOrigin(app.key)}`,
              timing && `Opened in ${timing.ms} ms (${timing.path})`,
            ]
              .filter(Boolean)
              .join("\n")}
            data-sandbox-origin={sandboxOrigin(app.key)}
            data-open-ms={timing?.ms}
            data-open-path={timing?.path}
          >
            {sourceLabel(app)}
          </code>
        )}
        <span className="spacer" />
        {error && <span className="error">{error}</span>}
        <button className="ghost" onClick={() => setGeneration((g) => g + 1)}>
          Restart
        </button>
      </div>
      <div className="app-stage">
        {!loaded && (
          <div className="app-loading" role="status">
            Opening {app?.name ?? "app"}…
          </div>
        )}
        {app && (
          <iframe
            key={generation}
            ref={frame}
            className={`app-frame${loaded ? " loaded" : ""}`}
            title={app.name}
          />
        )}
      </div>
    </div>
  );
}
