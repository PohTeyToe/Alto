# Origins & Endpoints

> **Sources:** `workers/sandbox/src/config.ts`, `workers/sandbox/src/frame-policy.ts`, `workers/sandbox/src/inject.ts`, `workers/sandbox/api.ts`, `workers/sandbox/worker.ts`, `workers/sandbox/src/sw.ts`, `packages/sdk/src/parent-origin.ts`, `workers/dashboard/src/lib/sandbox-frame.ts`

Standard web browsers do not natively execute signed `.wbn` bundles or enforce per-app/per-parent origin isolation. Alto's **Web Sandbox Shim** (`workers/sandbox/`) implements that isolation on top of wildcard origins, Service Workers, CSP headers, and an injected HTML agent. A native host or browser with built-in bundle execution does not need this layer—only the [Frame Protocol](../01-frame-protocol/01-frame-protocol-runtime.md).

## Origin layout

App origins have the form `<label>.<suffix>`, where `<suffix>` is one of `APP_HOST_SUFFIXES` (`apps.auiusercontent.com`, `localhost`). There are no trusted shells: Alto's dashboard, any `https://` website embedding an app via `@alto-os/host`, `http://localhost` / `http://127.0.0.1` dev pages, and nested Alto apps all derive their own isolated origin per app.

| Kind | Hostname pattern | Purpose |
|---|---|---|
| App origin | `<52 base32 chars>.<suffix>` | One parent's isolated copy of one app. `label` is `labelIn(id, parentOrigin)` (or `labelInChain(id, chainOf(parentOrigin, key))` when salted). |
| Salted app fragment | `/__alto/boot.html#k=<key>` | Carries the per-app copy key derived from the parent's secret salt (never the salt itself). Cleared immediately via `history.replaceState` before app code runs. |
| Keep origin | `appos-keep.<suffix>` | Stores each embedding origin's backup salt (`alto:keep-salt` / `alto:salt`) and serves `/__alto/warm`. Never runs apps. |
| Companion origin | `<52 base32 chars>-companion.<suffix>` | Untrusted extension host beside an app (e.g., VS Code extensions). Serves the app's verified bundle read-only with separate storage and no boot page or shell access. |

## Parent frame policy

The sandbox boot and erase pages derive their parent from the browser-populated `event.origin` of the first `postMessage` from `window.parent` (locked for the document's lifetime) and check `frameParent(origin, window.parent === window.top)`:

- **Allowed parents:** Any `https:` origin, `http://localhost:*`, `http://127.0.0.1:*`, or another Alto app origin (`<52 base32 chars>.<suffix>`).
- **Refused parents:** Opaque origins (`"null"`, `file:`, `data:`, sandboxed frames without `allow-same-origin`), non-local `http:` origins, and an Alto app origin running as `window.top` (an app's page cannot embed apps when opened top-level). Refused parents receive `alto:error` with `code: "refused-parent"`.

## Iframe attributes & CSP

Both Alto's shell and `@alto-os/host` configure the app `<iframe>` identically:

- `sandbox`: `allow-scripts allow-same-origin allow-forms allow-popups allow-downloads allow-popups-to-escape-sandbox allow-storage-access-by-user-activation`
- `referrerPolicy`: `"no-referrer"`
- `style.colorScheme`: `"light"`, `"dark"`, or resolved `"system"` preference (observed by the app as `prefers-color-scheme`)
- `allow`: base features (`clipboard-write`, `screen-wake-lock`) plus manifest-declared `alto.permissions`
- **Sandbox CSP (`worker.ts`):** `frame-ancestors https: http://localhost:* http://127.0.0.1:*` (plus the owning app origin on companion origins); `boot.html` runs only its single hash-pinned inline script (`script-src '<hash>'`) and allows `connect-src 'self' https:` for direct DID document and range bundle reads.

## Injected agent & parent verification

The Service Worker injects `altoAgent` at the top of every HTML `<head>` with a per-response CSP nonce and the `data-alto-agent` attribute so it runs before any app script:

1. Top-level pages (`window.parent === window`) and same-origin child iframes of the app itself return immediately with no shell bridge.
2. Otherwise, the agent checks `window.name` for `alto-frame:<token> <parent>` where `<token>` matches `sessionStorage["appos:frame-token"]` and `<parent>` matches the origin recorded by boot.
3. On a direct `/__alto/open` load (no prior boot page), it falls back to `location.ancestorOrigins[0] === parent` (Chromium/WebKit) and writes `window.name` so subsequent reloads stay verified.
4. If verification fails, it posts `alto:empty` to `*`, calls `window.stop()`, clears the document, and throws.

| Symbol | Location | Meaning |
|---|---|---|
| `alto:parent` | `window["alto:parent"]` (non-writable) | Checked parent origin string. Read by `@alto-os/sdk`'s `parentOrigin()` so the SDK never trusts an unverified parent. |
| `alto:unchecked` | `NO_CHECKED_PARENT` (`parent-origin.ts`) | Sentinel returned by `parentOrigin()` when `script[data-alto-agent]` is present in the DOM yet `window["alto:parent"]` was not set (the agent did not run). Causes all SDK requests to fail with `"no-shell"`. |
| `alto:boot` | `id` on preflight `alto:hello` | Request ID used by the agent's `<head>` preflight `alto:hello` (`preflight: true`); its promise is attached to `window["alto:hello"]` for `@alto-os/sdk` to consume on startup. |

## Reserved sandbox endpoints

Paths under `/__alto/` belong to the sandbox shim and are never served from an app's Web Bundle.

| Endpoint | Methods | Served by | Description |
|---|---|---|---|
| `/__alto/boot.html` | `GET`, `HEAD` | Worker + SW cache | Boot controller document (`boot.ts`). Runs verification, storage, updates, carry, and salt storage. Returns `404` on companion origins; `503` if its script hash is unavailable. |
| `/__alto/sw.js` | `GET`, `HEAD` | Worker (`Service-Worker-Allowed: /`) | Per-origin Service Worker (`sw.ts`). Serves verified bundle responses, injects the sandbox agent into HTML, handles quick-open and companion gating. |
| `/__alto/open` | `GET` (navigate) | Service Worker | Direct quick-open: `/__alto/open?bundle=<bundleHash>&path=<appPath>[&key=<multikey>...]`. Serves `<appPath>` without booting if this origin serves `<bundleHash>` signed by one of `key`; otherwise returns an empty page that posts `alto:empty`. |
| `/__alto/erase.html` | `GET` | Worker (bypasses SW) | Standalone erase page (`erase-page.ts`). Allows a parent to erase a broken copy even if its Service Worker or boot page cannot run. |
| `/__alto/carry.html` | `GET` | Worker (bypasses SW) | Old-DID origin page (`carry.ts`) framed by the new-DID origin to verify and transfer app storage across a DID move. |
| `/__alto/proof` | `GET` | Service Worker | On a salted origin, returns `{ did, chain }` as JSON so callers can verify the origin's label (`labelInChain`); returns `404` on unsalted origins. |
| `/__alto/clear` | `POST` | Worker (`api.ts`) | Returns `204` with `Clear-Site-Data: "cookies", "storage"` only when `Sec-Fetch-Site: same-origin` (else `403`). Used internally by origin erasure. |
| `/__alto/warm` | `GET`, `HEAD` | Worker (`api.ts`) | Returns `204 No Content` with `Content-Security-Policy: default-src 'none'; sandbox; frame-ancestors ...`. Warms the browser's cross-site subframe HTTP/2 socket pool on `appos-keep` without committing a document. |
| `/__alto/companion` | `GET` | Service Worker | App-origin endpoint (`?have=<hash>[&record=1]`) queried by the injected `companionResponder` to hand the verified bundle metadata (in `x-alto-companion`) and bytes (`204` if unchanged) to a companion frame. |
| `/__alto/companion-relay.js` | `GET` | Service Worker | Script injected into companion-origin HTML pages (`companionRelay`) so the companion Service Worker can re-verify its pinned bundle hash after restart. |
| `/__alto/assets/` | `GET`, `HEAD` | Worker | Immutable (`max-age=31536000`) sandbox JS/CSS assets (`empty.ts`, `companion.ts`). Missing assets return `404`, never fallback HTML. |
| `/__alto/fonts/` | `GET`, `HEAD` | Worker + SW cache | Immutable (`max-age=31536000`) `alto-ui` font assets. |
| `/__alto/boot-hash.txt` | — | Internal (`404` externally) | Build-time SHA-256 CSP hash of `boot.html`'s inline script; never exposed over HTTP. |
| `/__appos/sw.js` | `GET` | Worker | Legacy pre-rename Service Worker path. Serves `RETIRE_SW`, which claims clients, unregisters itself, and reloads pages onto `/__alto/sw.js`. |
