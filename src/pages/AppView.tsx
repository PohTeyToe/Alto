import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router";
import { getApp, sourceLabel, type InstalledApp } from "../lib/apps";
import { launch, sandboxOrigin } from "../lib/sandbox";

export function AppView() {
  const { id } = useParams();
  const [app, setApp] = useState<InstalledApp | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [generation, setGeneration] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    if (!id) return;
    getApp(id).then((a) => setApp(a ?? null), (e: Error) => setError(e.message));
  }, [id]);

  useEffect(() => {
    if (!app || !frame.current) return;
    setError(null);
    setLoaded(false);
    return launch(frame.current, app, {
      onError: setError,
      onAppLoaded: () => setLoaded(true),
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
            title={`Sandbox: ${sandboxOrigin(app.key)}`}
            data-sandbox-origin={sandboxOrigin(app.key)}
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
