# appOS

A web home screen that runs `.wbn` app bundles. Each app runs on its own
sandbox origin, which `sandbox/` provides: a boot page at
`/__appos/boot.html` and a service worker at `/__appos/sw.js` that serves the
app's files from IndexedDB.

## Develop

```sh
pnpm install
pnpm dev        # dashboard on :10031
pnpm sandbox    # sandbox on :10032 (<key>.localhost:10032 per app)
```

## Build apps with agents

- **Dev viewer** (`/dev`): dev apps keep their source files in the
  dashboard's IndexedDB (`appos-dev`). Every change rebuilds a bundle and
  reloads the running app; its console output and errors show in the log
  panel. "Add to home screen" promotes it to a normal app.
- **WebMCP**: the page registers `list_apps`, `create_dev_app`,
  `write_file`, `read_file`, `list_files`, `delete_file`, `open_app`,
  `get_app_logs`, `promote_dev_app` and `install_app_from_url` with
  `document.modelContext` (or `navigator.modelContext`). The ChatGPT desktop
  app's built-in browser calls them once "Enable site tools" is on.
- **MCP**: the dev server serves the same tools at `/__appos/mcp`
  (streamable HTTP, `Authorization: Bearer <token>`). Calls run in the
  newest open dashboard tab.
- **Push**: `pnpm appos push <dir|file.wbn>` builds a folder if needed and
  installs it in the open dashboard, or updates the app pushed from the same
  slot. Other machines can fetch the CLI from `/__appos/cli.mjs`.

The relay token is created in `.appos-token` (gitignored) and printed when
`pnpm dev` starts. The Docs app at `/docs/codex` has copy-paste setup for
Codex and Claude Code.

## Deploying the sandbox

The sandbox runs as the Cloudflare Worker `appos-sandbox`, one origin per app
at `https://<app-key>.apps.auiusercontent.com`.

```sh
export CLOUDFLARE_ACCOUNT_ID=5c52327048f352f85fb041947c406ab4
pnpm sandbox:deploy   # builds sandbox/dist, then wrangler deploy
```

- `sandbox/wrangler.jsonc`: route `*.apps.auiusercontent.com/*` on the
  `auiusercontent.com` zone, static assets from `sandbox/dist`.
- `sandbox/worker.ts`: adds `Service-Worker-Allowed: /` to `sw.js`,
  `Cache-Control: no-cache` to `sw.js` and the HTML pages, a CSP on the HTML
  pages, and long caching on the hashed assets. Paths with no file get
  `index.html`, the "no app here" page.
- Allowed dashboards: `ALLOWED_PARENTS` in `sandbox/src/config.ts`. The boot
  page checks it and the worker turns it into CSP `frame-ancestors`. Add a
  new dashboard origin there and redeploy.

Point a dashboard at the live sandbox with:

```sh
VITE_APPOS_SANDBOX_ORIGIN='https://{key}.apps.auiusercontent.com' pnpm dev
```

One-time zone setup (already done):

- DNS: `CNAME *.apps.auiusercontent.com → auiusercontent.com`, proxied.
- TLS: Universal SSL only covers one level of subdomain, so an advanced
  certificate pack covers `auiusercontent.com, *.apps.auiusercontent.com`
  (Google CA, TXT validation, 90 days, auto-renewing). It uses the zone's
  existing Advanced Certificate Manager subscription.
- `*.auiusercontent.com` is on the Public Suffix List, so each
  `<key>.apps.auiusercontent.com` is its own site.
