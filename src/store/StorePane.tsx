import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { AppIcon } from "../components/AppIcon";
import { installFromUrl, listApps, onAppsChanged, type AppSummary } from "../lib/apps";
import { loadCatalog, type CatalogApp } from "../lib/catalog";
import { openApp } from "../lib/files";
import { markOpenStart } from "../lib/sandbox";
import { setTabInfo } from "../lib/tabs";
import { drawNextWindow } from "../canvas/Launcher";
import "./store.css";


function omit<T>(o: Record<string, T>, key: string): Record<string, T> {
  const next = { ...o };
  delete next[key];
  return next;
}


/**
 * The built-in App Store: the apps in public/apps/catalog.json. "Get"
 * installs the signed bundle like any app (verified, with its update feed);
 * apps already here show Open, which opens them as Apps does.
 */
export function StorePane({ id, active, windowed, side }: { id: string; active: boolean; windowed?: boolean; side?: boolean }) {
  const [catalog, setCatalog] = useState<CatalogApp[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [apps, setApps] = useState<AppSummary[]>([]);
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [failed, setFailed] = useState<Record<string, string>>({});
  const navigate = useNavigate();

  useEffect(() => {
    setTabInfo(id, {
      name: "App Store",
      icon: "/icons/store.svg",
      appKey: "store",
      origin: location.origin,
      publisher: "appOS",
      title: "App Store\nApps for appOS",
    });
  }, [id]);

  const load = useCallback(() => {
    loadCatalog().then(setCatalog, (e: Error) => setError(e.message));
  }, []);
  useEffect(load, [load]);

  useEffect(() => {
    let stale = false;
    const refresh = () =>
      void listApps().then((list) => {
        if (!stale) setApps(list);
      });
    refresh();
    const offApps = onAppsChanged(refresh);
    return () => {
      stale = true;
      offApps();
    };
  }, []);

  async function add(c: CatalogApp) {
    setBusy((b) => ({ ...b, [c.id]: true }));
    setFailed((f) => omit(f, c.id));
    try {
      await installFromUrl(c.bundle);
    } catch (e) {
      setFailed((f) => ({ ...f, [c.id]: e instanceof Error ? e.message : String(e) }));
    } finally {
      setBusy((b) => omit(b, c.id));
    }
  }

  async function open(c: CatalogApp, app: AppSummary) {
    setFailed((f) => omit(f, c.id));
    try {
      const id = await openApp(app.id);
      markOpenStart();
      // On the canvas, the window opens where it is drawn.
      drawNextWindow();
      // Several files: Home lists them.
      navigate(id ? `/apps/${id}` : "/");
    } catch (e) {
      setFailed((f) => ({ ...f, [c.id]: e instanceof Error ? e.message : String(e) }));
    }
  }

  return (
    <div
      className={`app-pane store-pane${active ? " active" : ""}${windowed ? " windowed" : ""}${side ? " side" : ""}`}
      data-app-id={id}
      inert={!active && !windowed}
    >
      <div className="store">
        <h1>App Store</h1>
        {error ? (
          <div className="store-error" role="alert">
            <p>{error}</p>
            <button className="ghost" onClick={() => (setError(null), load())}>
              Try again
            </button>
          </div>
        ) : !catalog ? (
          <p className="store-empty" role="status">
            Loading…
          </p>
        ) : catalog.length === 0 ? (
          <p className="store-empty">No apps yet.</p>
        ) : (
          <ul className="store-list" aria-label="Apps">
            {catalog.map((c) => {
              const installed = apps.find((a) => a.bundleId === c.id);
              const adding = !!busy[c.id];
              return (
                <li key={c.id} className="store-row" data-app={c.id}>
                  <AppIcon name={c.name} icon={c.icon} appKey={c.id} />
                  <div className="store-text">
                    <span className="store-name">{c.name}</span>
                    <span className="store-desc">{c.description}</span>
                    <span className="store-meta" title={c.id}>
                      {c.publisher}
                    </span>
                    {failed[c.id] && (
                      <span className="store-fail" role="alert">
                        {failed[c.id]}
                      </span>
                    )}
                  </div>
                  {installed ? (
                    <button className="store-get" aria-label={`Open ${c.name}`} onClick={() => void open(c, installed)}>
                      Open
                    </button>
                  ) : (
                    <button className="store-get primary" aria-label={`Get ${c.name}`} disabled={adding} onClick={() => void add(c)}>
                      {adding ? "Getting…" : "Get"}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
