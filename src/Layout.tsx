import { useEffect, useRef, type MouseEvent } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { AgentBridge } from "./components/AgentBridge";
import { AppIcon } from "./components/AppIcon";
import { DropToInstall } from "./components/DropToInstall";
import { lastUsedTab, closeTab, useTabInfo, useTabs } from "./lib/tabs";
import { PRODUCT_NAME } from "./name";
import { AppHost, activeAppId } from "./pages/AppView";

export function Layout() {
  const location = useLocation();
  const inApp = Boolean(activeAppId(location.pathname));
  return (
    <div className="shell">
      <header className="header">
        <span className="brand">{PRODUCT_NAME}</span>
        <nav className="nav" aria-label="System">
          <NavLink to="/" end>
            Dashboard
          </NavLink>
          <NavLink to="/dev">Dev</NavLink>
          <NavLink to="/docs">Docs</NavLink>
        </nav>
        <AppTabs />
      </header>
      <main className={`main${inApp ? " in-app" : ""}`}>
        <Outlet />
        <AppHost />
      </main>
      <DropToInstall />
      <AgentBridge />
    </div>
  );
}

function AppTabs() {
  const tabs = useTabs();
  const active = activeAppId(useLocation().pathname);
  const strip = useRef<HTMLDivElement>(null);

  // Keep the active tab in view when the strip scrolls.
  useEffect(() => {
    strip.current
      ?.querySelector<HTMLElement>(".app-tab.active")
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active, tabs]);

  if (tabs.length === 0) return null;
  return (
    <div className="app-tabs" ref={strip} role="tablist" aria-label="Open apps">
      {tabs.map((id) => (
        <AppTab key={id} id={id} active={id === active} />
      ))}
    </div>
  );
}

function AppTab({ id, active }: { id: string; active: boolean }) {
  const info = useTabInfo(id);
  const navigate = useNavigate();
  const name = info?.name ?? "…";
  const close = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    closeTab(id);
    if (active) {
      const next = lastUsedTab(id);
      navigate(next ? `/apps/${next}` : "/");
    }
  };
  return (
    <div
      className={`app-tab${active ? " active" : ""}${info?.error ? " has-error" : ""}`}
      role="tab"
      aria-selected={active}
      data-tab-id={id}
      data-sandbox-origin={info?.origin}
      data-publisher={info?.publisher}
      data-open-ms={info?.openMs}
      data-open-path={info?.openPath}
      title={info?.title}
    >
      <NavLink
        to={`/apps/${id}`}
        className="app-tab-link"
        onAuxClick={(e) => e.button === 1 && close(e)}
      >
        <AppIcon name={name} icon={info?.icon} appKey={info?.appKey ?? id} />
        <span className="app-tab-name">{name}</span>
      </NavLink>
      <button className="app-tab-close" aria-label={`Close ${name}`} onClick={close}>
        ×
      </button>
    </div>
  );
}
