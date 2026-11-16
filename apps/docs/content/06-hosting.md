# Hosting

Every app runs on its own sandbox origin, served by a service worker from the bundle. The dashboard and the sandbox are two builds.

## Production

Apps run at `https://<app-key>.apps.auiusercontent.com`. `auiusercontent.com` is on the Public Suffix List, so each app is its own site: no shared cookies or storage between apps, or with appOS.

Build the dashboard with the sandbox origin template:

```sh
VITE_APPOS_SANDBOX_ORIGIN="https://{key}.apps.auiusercontent.com" pnpm build
```

The sandbox only accepts bundles from, and only reports logs to, the parent origins in `sandbox/src/config.ts` (`ALLOWED_PARENTS`). The worker turns the same list into the CSP `frame-ancestors`. To allow a production dashboard, add its origin there and deploy:

```sh
pnpm sandbox:deploy
```

## Development

- **Dashboard**: `:10031` (`pnpm dev`), with the dev relay for `appos push` and MCP.
- **Sandbox**: `:10032` (`pnpm sandbox`). On localhost each app gets `<key>.localhost:10032`; on the tailnet all apps share `:10032`.
- **Other ports**: `VITE_APPOS_SANDBOX_PORT` for the dashboard, plus `VITE_APPOS_TEST_PARENTS` for a test sandbox build.
- **Local app servers**: apps from a URL may also come from the origins in `VITE_APPOS_DEV_REMOTE_ORIGINS` (comma-separated, http allowed; empty by default), for a dev dashboard and the local sandbox. The deployed sandbox takes only public https hosts.
- **Local update feeds**: a dev dashboard and the local sandbox also fetch updates from the origins in `VITE_APPOS_DEV_UPDATE_ORIGINS` (comma-separated, any port; `https://mac-mini.taile68139.ts.net:10061` by default). The deployed sandbox ignores it.
