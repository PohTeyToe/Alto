import { NavLink, Outlet } from "react-router";

export function DocsLayout() {
  return (
    <div className="docs">
      <aside className="docs-nav">
        <NavLink to="/docs/app-files">App files</NavLink>
      </aside>
      <article className="docs-body">
        <Outlet />
      </article>
    </div>
  );
}
