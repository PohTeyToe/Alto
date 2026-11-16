import { PRODUCT_NAME } from "../../name";

export function Hosting() {
  return (
    <>
      <h1>Hosting</h1>
      <p>
        Every app runs on its own sandbox origin, served by a service worker from the bundle.
        The dashboard and the sandbox are two builds.
      </p>

      <h2>Production</h2>
      <p>
        Apps run at <code>https://&lt;app-key&gt;.apps.auiusercontent.com</code>.{" "}
        <code>auiusercontent.com</code> is on the Public Suffix List, so each app is its own
        site: no shared cookies or storage between apps, or with {PRODUCT_NAME}.
      </p>
      <p>Build the dashboard with the sandbox origin template:</p>
      <pre>
        <code>VITE_APPOS_SANDBOX_ORIGIN="https://{"{key}"}.apps.auiusercontent.com" pnpm build</code>
      </pre>
      <p>
        The sandbox only accepts bundles from, and only reports logs to, the parent origins
        in <code>sandbox/src/config.ts</code> (<code>ALLOWED_PARENTS</code>). The worker turns
        the same list into the CSP <code>frame-ancestors</code>. To allow a production
        dashboard, add its origin there and deploy:
      </p>
      <pre>
        <code>pnpm sandbox:deploy</code>
      </pre>

      <h2>Development</h2>
      <dl className="tool-list">
        <div>
          <dt>Dashboard</dt>
          <dd>
            <code>:10031</code> (<code>pnpm dev</code>), with the dev relay for{" "}
            <code>appos push</code> and MCP
          </dd>
        </div>
        <div>
          <dt>Sandbox</dt>
          <dd>
            <code>:10032</code> (<code>pnpm sandbox</code>). On localhost each app gets{" "}
            <code>&lt;key&gt;.localhost:10032</code>; on the tailnet all apps share{" "}
            <code>:10032</code>.
          </dd>
        </div>
        <div>
          <dt>Other ports</dt>
          <dd>
            <code>VITE_APPOS_SANDBOX_PORT</code> for the dashboard, plus{" "}
            <code>VITE_APPOS_TEST_PARENTS</code> for a test sandbox build
          </dd>
        </div>
      </dl>
    </>
  );
}
