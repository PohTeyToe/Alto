import { NavLink, Outlet } from "react-router";
import { AgentBridge } from "./components/AgentBridge";
import { DropToInstall } from "./components/DropToInstall";
import { PRODUCT_NAME } from "./name";

export function Layout() {
  return (
    <div className="shell">
      <header className="header">
        <span className="brand">{PRODUCT_NAME}</span>
        <nav className="nav">
          <NavLink to="/" end>
            Dashboard
          </NavLink>
          <NavLink to="/dev">Dev</NavLink>
          <NavLink to="/docs">Docs</NavLink>
        </nav>
      </header>
      <main className="main">
        <Outlet />
      </main>
      <DropToInstall />
      <AgentBridge />
    </div>
  );
}
