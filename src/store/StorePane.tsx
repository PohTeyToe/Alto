import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { AppIcon } from "../components/AppIcon";
import { installFromUrl, listApps, onAppsChanged, putOnHome, type AppSummary } from "../lib/apps";
import { loadCatalog, type CatalogApp } from "../lib/catalog";
import { getHome, listGrains, onGrainsChanged, sortRecent, type Grain, type HomeEntry } from "../lib/grains";
import { markOpenStart } from "../lib/sandbox";
import { setTabInfo } from "../lib/tabs";
import { drawNextWindow } from "../canvas/Launcher";
import "./store.css";

interface Local {
  apps: AppSummary[];
  home: HomeEntry[];
  grains: Grain[];
}

function omit<T>(o: Record<string, T>, key: string): Record<string, T> {
  const next = { ...o };
  delete next[key];
  return next;
}

const onHome = (home: HomeEntry[], appId: string) =>
  home.some((e) => (e.type === "app" ? e.id === appId : e.type === "folder" && e.apps.includes(appId)));

/**
 * The built-in App Store: the apps in public/apps/catalog.json. "Add to Home"
 * installs the signed bundle like any app (verified, with its update feed)
 * and puts its launcher on Home; apps already there show Open.
 */
export function StorePane({ id, active, windowed }: { id: string; active: boolean; windowed?: boolean }) {
  const [catalog, setCatalog] = useState<CatalogApp[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [local, setLocal] = useState<Local>({ apps: [], home: [], grains: [] });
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
      void Promise.all([listApps(), getHome(), listGrains()]).then(([apps, home, grains]) => {
        if (!stale) setLocal({ apps, home, grains });
      });
    refresh();
    const offApps = onAppsChanged(refresh);
    const offGrains = onGrainsChanged(refresh);
    return () => {
      stale = true;
      offApps();
      offGrains();
    };
  }, []);

  async function add(c: CatalogApp, installed: AppSummary | undefined) {
    setBusy((b) => ({ ...b, [c.id]: true }));
    setFailed((f) => omit(f, c.id));
    try {
      if (installed) await putOnHome(installed);
      else await installFromUrl(c.bundle);
    } catch (e) {
      setFailed((f) => ({ ...f, [c.id]: e instanceof Error ? e.message : String(e) }));
    } finally {
      setBusy((b) => omit(b, c.id));
    }
  }

  function open(app: AppSummary) {
    const g = sortRecent(local.grains.filter((x) => x.app === app.id))[0];
    markOpenStart();
    // On the canvas, the window opens where it is drawn.
    drawNextWindow();
    navigate(`/apps/${g?.id ?? app.id}`);
  }

  return (
    <div
      className={`app-pane store-pane${active ? " active" : ""}${windowed ? " windowed" : ""}`}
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
              const installed = local.apps.find((a) => a.bundleId === c.id);
              const added = !!installed && onHome(local.home, installed.id);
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
                  {added ? (
                    <button className="store-get" aria-label={`Open ${c.name}`} onClick={() => open(installed)}>
                      Open
                    </button>
                  ) : (
                    <button
                      className="store-get primary"
                      aria-label={`Add ${c.name} to Home`}
                      disabled={adding}
                      onClick={() => void add(c, installed)}
                    >
                      {adding ? "Adding…" : "Add to Home"}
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
