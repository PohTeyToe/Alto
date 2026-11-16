import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useParams } from "react-router";
import {
  getApp,
  listApps,
  onAppsChanged,
  publisherLabel,
  sourceLabel,
  type InstalledApp,
  type VerifiedSummary,
} from "../lib/apps";
import { launch, sandboxOrigin, type OpenTiming } from "../lib/sandbox";
import { closeTab, getTabs, openTab, setTabInfo, takeStartPath, useTabs } from "../lib/tabs";
import { updateApp } from "../lib/apps";
import { appForLaunch, checkOnOpen } from "../lib/updates";

/** The /apps/:id route: selects (or opens) that app's tab. The app itself
 * runs in AppHost, which lives outside the routes. */
export function AppRoute() {
  const { id } = useParams();
  useEffect(() => {
    if (!id) return;
    const opening = !getTabs().includes(id);
    openTab(id);
    // Opening an app (not selecting its open tab) checks for an update.
    if (opening) {
      checkOnOpen(id);
      void updateApp(id, { lastOpenedAt: Date.now() });
    }
  }, [id]);
  return null;
}

/** The id of the app tab the route points at, if any. */
export function activeAppId(pathname: string): string | undefined {
  return /^\/apps\/([^/]+)$/.exec(pathname)?.[1];
}

/**
 * Every open tab's app, each in its own iframe that stays alive while other
 * tabs or pages show. Only the active tab is visible. Rendered by Layout, so
 * route changes never unmount the frames; closing a tab does.
 */
export function AppHost() {
  const tabs = useTabs();
  const active = activeAppId(useLocation().pathname);

  // Tabs of removed apps close.
  useEffect(() => {
    const prune = () =>
      void listApps().then((apps) => {
        const ids = new Set(apps.map((a) => a.id));
        for (const t of tabs) if (!ids.has(t)) closeTab(t);
      });
    prune();
    return onAppsChanged(prune);
  }, [tabs]);

  return (
    <div className={`app-host${active ? " active" : ""}`} aria-hidden={active ? undefined : true}>
      {tabs.map((id) => (
        <AppPane key={id} id={id} active={id === active} />
      ))}
    </div>
  );
}

function AppPane({ id, active }: { id: string; active: boolean }) {
  const [app, setApp] = useState<InstalledApp | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | undefined>(undefined);
  const [generation, setGeneration] = useState(0);
  const [takeover, setTakeover] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [timing, setTiming] = useState<OpenTiming | null>(null);
  const [identity, setIdentity] = useState<VerifiedSummary | null>(null);
  const frame = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    // A verified update that waited for the app to close applies first.
    appForLaunch(id).then(
      (a) => setApp((current) => (current && a && current.hash === a.hash ? current : (a ?? null))),
      (e: Error) => setError(e.message),
    );
    // A push or promote can replace the bundle while the app is open: reload.
    return onAppsChanged(() => {
      void getApp(id).then((a) => {
        setTemporary(a?.temporary === true);
        setApp((current) => (current && a && current.hash === a.hash ? current : (a ?? null)));
      });
    });
  }, [id]);
  // Installing a temporary app changes only this; the app keeps running.
  const [temporary, setTemporary] = useState(false);
  useEffect(() => setTemporary(app?.temporary === true), [app]);

  useEffect(() => {
    if (!app || !frame.current) return;
    setError(null);
    setErrorCode(undefined);
    setLoaded(false);
    setTiming(null);
    setIdentity(null);
    const run = takeover;
    setTakeover(false);
    const startPath = takeStartPath(id);
    return launch(
      frame.current,
      app,
      {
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
      },
      { takeover: run, startPath },
    );
    // `takeover` is read once per launch; a generation bump starts it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app, generation]);

  // What the header tab shows: name, icon, tooltip and test hooks.
  const verified = identity ?? app?.sandbox?.identity;
  useEffect(() => {
    if (!app) return;
    const origin = sandboxOrigin(app.key);
    setTabInfo(id, {
      name: app.name,
      icon: app.icon,
      appKey: app.key,
      origin,
      publisher: publisherLabel({ ...app, verifiedId: verified?.id }).text,
      openMs: timing?.ms,
      openPath: timing?.path,
      error: error ?? undefined,
      temporary,
      title: [
        app.name,
        publisherLabel({ ...app, verifiedId: verified?.id }).text,
        `DID: ${app.bundleId}`,
        `From: ${sourceLabel(app)}`,
        `Origin: ${origin}`,
        verified?.keysChanged && "Keys changed since install",
        timing && `Opened in ${timing.ms} ms (${timing.path})`,
      ]
        .filter(Boolean)
        .join("\n"),
    });
  }, [id, app, timing, verified, error, temporary]);

  return (
    <div className={`app-pane${active ? " active" : ""}`} data-app-id={id} inert={!active}>
      {app === null ? (
        <div className="app-message">
          <p>This app is no longer installed.</p>
          <Link className="ghost" to="/" onClick={() => closeTab(id)}>
            Close tab
          </Link>
        </div>
      ) : error ? (
        <div className="app-message" role="alert">
          <h2>{app?.name ?? "This app"} can't open</h2>
          <p>{error}</p>
          {errorCode === "keys-changed" && (
            <button
              className="danger"
              onClick={() => {
                if (!confirm(`Replace ${app?.name ?? "this app"} with the version signed by the new key? Its data on this device will be erased.`)) return;
                setTakeover(true);
                setGeneration((g) => g + 1);
              }}
            >
              Replace and erase data
            </button>
          )}
        </div>
      ) : (
        !loaded && (
          <div className="app-message app-loading" role="status">
            Opening {app?.name ?? "app"}…
          </div>
        )
      )}
      {app && (
        <iframe
          key={generation}
          ref={frame}
          className={`app-frame${loaded && !error ? " loaded" : ""}`}
          title={app.name}
          // Share links and the like: apps may copy to the clipboard.
          allow="clipboard-write"
        />
      )}
    </div>
  );
}
