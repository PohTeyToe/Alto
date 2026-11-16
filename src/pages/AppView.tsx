import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router";
import { getApp, onAppsChanged, publisherLabel, sourceLabel, type InstalledApp, type VerifiedSummary } from "../lib/apps";
import { launch, sandboxOrigin, type OpenTiming } from "../lib/sandbox";

export function AppView() {
  const { id } = useParams();
  const [app, setApp] = useState<InstalledApp | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | undefined>(undefined);
  const [takeover, setTakeover] = useState(false);
  const [generation, setGeneration] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [timing, setTiming] = useState<OpenTiming | null>(null);
  const [identity, setIdentity] = useState<VerifiedSummary | null>(null);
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
    setErrorCode(undefined);
    setLoaded(false);
    setTiming(null);
    setIdentity(null);
    const run = takeover;
    setTakeover(false);
    return launch(frame.current, app, {
      onError: (message, code) => {
        setError(message);
        setErrorCode(code);
      },
      onAppLoaded: (t) => {
        setTiming(t);
        setLoaded(true);
      },
      onHide: () => setLoaded(false),
      onIdentity: setIdentity,
    }, { takeover: run });
    // `takeover` is read once per launch; a generation bump starts it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app, generation]);

  if (app === null) {
    return (
      <div className="page">
        <p className="muted">App not found. <Link to="/">Back to Dashboard</Link></p>
      </div>
    );
  }

  // The identity this open verified wins over what was stored before.
  const verified = identity ?? app?.sandbox?.identity;
  const publisher = app ? publisherLabel({ ...app, verifiedId: verified?.id }) : undefined;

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
              `DID: ${app.bundleId}`,
              `From: ${sourceLabel(app)}`,
              `Origin: ${sandboxOrigin(app.key)}`,
              verified?.keysChanged && "Keys changed since install",
              timing && `Opened in ${timing.ms} ms (${timing.path})`,
            ]
              .filter(Boolean)
              .join("\n")}
            data-sandbox-origin={sandboxOrigin(app.key)}
            data-open-ms={timing?.ms}
            data-open-path={timing?.path}
          >
            {publisher?.text}
          </code>
        )}
        <span className="spacer" />
        {error && <span className="error">{error}</span>}
        {errorCode === "keys-changed" && (
          <button
            className="ghost danger"
            onClick={() => {
              if (!confirm(`Replace ${app?.name ?? "this app"} with the version signed by the new key? Its data on this device will be erased.`)) return;
              setTakeover(true);
              setGeneration((g) => g + 1);
            }}
          >
            Replace and erase data
          </button>
        )}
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
