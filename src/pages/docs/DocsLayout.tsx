import { NavLink, Outlet } from "react-router";
import { InstallEntry } from "../../components/PwaPrompts";

export function DocsLayout() {
  return (
    <div className="docs">
      <aside className="docs-nav">
        <NavLink to="/docs/app-files">App files</NavLink>
        <NavLink to="/docs/signing">Signing and identity</NavLink>
        <NavLink to="/docs/updates">Updates</NavLink>
        <NavLink to="/docs/cloud">Cloud backends</NavLink>
        <NavLink to="/docs/codex">Build with agents</NavLink>
        <NavLink to="/docs/hosting">Hosting</NavLink>
        <InstallEntry />
      </aside>
      <article className="docs-body">
        <Outlet />
      </article>
    </div>
  );
}
