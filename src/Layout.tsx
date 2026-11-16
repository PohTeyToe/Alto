import { useEffect, useRef, type MouseEvent } from "react";
import { useReorder } from "./components/useReorder";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { AgentBridge } from "./components/AgentBridge";
import { AppIcon } from "./components/AppIcon";
import { DropToInstall } from "./components/DropToInstall";
import { PwaPrompts } from "./components/PwaPrompts";
import { closeTab, lastUsedTab, reorderTabs, useTabInfo, useTabs } from "./lib/tabs";
import { PRODUCT_NAME } from "./name";
import { updateApp } from "./lib/apps";
import { AccountButton } from "./components/Account";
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
        <AccountButton />
      </header>
      <main className={`main${inApp ? " in-app" : ""}`}>
        <Outlet />
        <AppHost />
      </main>
      <DropToInstall />
      <PwaPrompts />
      <AgentBridge />
    </div>
  );
}

type Reorder = ReturnType<typeof useReorder<string>>;

/** App tabs, after the system tabs. Drag to reorder (touch: hold, then drag);
 * the system tabs never move. */
function AppTabs() {
  const tabs = useTabs();
  const active = activeAppId(useLocation().pathname);
  const reorder = useReorder<string>({
    items: tabs,
    getId: (id) => id,
    onLift: () => {},
    onDragStart: () => {},
    onReorder: reorderTabs,
    axis: "x",
  });
  return (
    <ul
      className="app-tabs"
      ref={reorder.gridRef}
      role="tablist"
      aria-label="Open apps"
      hidden={tabs.length === 0}
    >
      {tabs.map((id) => (
        <AppTab key={id} id={id} active={id === active} reorder={reorder} />
      ))}
    </ul>
  );
}

function AppTab({ id, active, reorder }: { id: string; active: boolean; reorder: Reorder }) {
  const info = useTabInfo(id);
  const navigate = useNavigate();
  const name = info?.name ?? "…";
  const ref = useRef<HTMLLIElement>(null);

  // The selected tab scrolls into view, again once its name has loaded.
  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active, name]);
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
    <li
      ref={ref}
      className={`app-tab${active ? " active" : ""}${info?.error ? " has-error" : ""}`}
      role="tab"
      aria-selected={active}
      data-id={id}
      data-tab-id={id}
      onPointerDown={(e) => reorder.onPointerDown(id, e)}
      onContextMenu={(e) => {
        // A touch hold lifts the tab for dragging; no native menu.
        if (reorder.touchActive()) e.preventDefault();
      }}
      data-sandbox-origin={info?.origin}
      data-publisher={info?.publisher}
      data-open-ms={info?.openMs}
      data-open-path={info?.openPath}
      title={info?.title}
    >
      <NavLink
        to={`/apps/${id}`}
        className="app-tab-link"
        draggable={false}
        onDragStart={(e) => e.preventDefault()}
        onClick={(e) => {
          // The click that ends a drag doesn't select the tab.
          if (reorder.consumeClick()) e.preventDefault();
        }}
        onAuxClick={(e) => e.button === 1 && close(e)}
      >
        <AppIcon name={name} icon={info?.icon} appKey={info?.appKey ?? id} />
        <span className="app-tab-name">{name}</span>
      </NavLink>
      {info?.temporary && (
        <button
          className="app-tab-install"
          title={`Add ${name} to your home screen. It keeps its data.`}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            void updateApp(id, { temporary: undefined }, { notify: true });
          }}
        >
          Install
        </button>
      )}
      <button
        className="app-tab-close"
        aria-label={`Close ${name}`}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={close}
      >
        ×
      </button>
    </li>
  );
}
