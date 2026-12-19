# Runtime & Lifecycle

> **Sources:** `workers/sandbox/src/inject.ts`, `workers/dashboard/src/lib/sandbox-frame.ts`, `workers/dashboard/src/lib/sandbox.ts`, `workers/dashboard/src/lib/frame-pinch.ts`, `packages/host/src/loader.ts`, `packages/host/src/embed.ts`, `packages/sdk/src/index.ts`

Once an app document is running inside a host or shell frame, it communicates with its parent over `window.parent.postMessage` using `alto:*` messages. This layer is independent of how the app bundle was loaded or isolated; see [Web Sandbox Shim](../02-web-sandbox-shim/01-web-shim-origins.md) for the browser-side origin, Service Worker, and boot mechanics.

## Session handshake

| Message | Direction | Payload | Description |
|---|---|---|---|
| `alto:hello` | `app → parent` | `{ type, id: string, preflight?: boolean, acks?: boolean }` | Identifies the frame to its parent and queries the runtime context. `acks: true` signals that the app acknowledges deleted local files via `alto:removed-done`. (In web browsers, the sandbox shim may also send a `<head>` preflight; see [Origins & Endpoints](../02-web-sandbox-shim/01-web-shim-origins.md).) |
| `alto:hello:reply` | `parent → app` | `{ type, id: string, did: string, name?: string, version: string, build?: number, grain?: LiveFile, removed?: string[], markSpace?: number, embedded?: { app: { did, name }, role?: "viewer" }, selection?: EmbeddedSelection \| null, site?: true, dbat?: BrokerInfo, preflightSkipped?: true }` | Returns app identity, host environment (`site: true` for `@alto-os/host` embeds), active live file (`grain`), deleted local files (`removed`), shell chrome inset (`markSpace`), nested embed context, and optional DBAT broker. |

## Reveal & lifecycle

The host keeps a freshly loaded frame hidden until it paints and releases any startup holds.

| Message | Direction | Payload | Description |
|---|---|---|---|
| `alto:painted` | `frame → parent` | `{ type }` | Posted once after `DOMContentLoaded` and first contentful paint. Parent reveals the frame once all holds are released (with a `1500 ms` fallback after `load`). |
| `alto:hold` | `app → parent` | `{ type, hold: string }` | Registers a named reveal hold (`alto.delayShow()`) before the frame is shown. Capped at `5000 ms` after `load`. |
| `alto:release` | `app → parent` | `{ type, hold: string }` | Releases a previously registered reveal hold. When the last hold clears and the page has painted, the parent reveals the frame. |
| `alto:restart` | `app → parent` | `{ type, id: string }` | Asks the parent to reload the frame at its current path (e.g., after a `clipboard` or `local-network` permission change updates `iframe.allow`). On success the frame unloads with no reply. |
| `alto:restart:reply` | `parent → app` | `{ type, id: string, error: "unavailable", message: string }` | Returned only when the parent cannot restart the frame (e.g., an embedded child page). |

## Navigation, history & input

| Message | Direction | Payload | Description |
|---|---|---|---|
| `alto:location` | `frame → parent` | `{ type, path: string, owned: boolean, state?: unknown, push?: boolean }` | Sent on load and on every `history.pushState`, `history.replaceState`, `popstate`, and `hashchange`. When `owned` is `true`, `pushState` is rewritten to `replaceState` so the shell owns browser history entries. |
| `alto:own-history` | `parent → frame` | `{ type, own: boolean }` | Toggles shell-owned history mode inside the frame; triggers an immediate `alto:location` report. |
| `alto:navigate` | `parent → frame` | `{ type, path: string, state?: unknown }` | Navigates the running app to a same-origin path (`/a?b#c`; rejects external URLs and reserved paths). Updates `history` and dispatches `popstate` (and `hashchange` if the hash changed). |
| `alto:pinch-in` | `parent → frame` | `{ type, x: number, y: number, deltaY: number, deltaMode?: number }` | Forwards a trackpad pinch gesture captured by the parent over the iframe as a synthetic `ctrlKey` `WheelEvent` at `(x, y)` inside the app. |
| `alto:open-external` | `app → parent` | `{ type, id: string, url: unknown }` | Requests opening an external `https:` URL off the parent's origin in a new top-level window. Handled synchronously in `sandbox-frame.ts` to preserve user activation. |
| `alto:open-external:reply` | `parent → app` | `{ type, id: string, error?: "rate-limited" \| "bad-request", message?: string }` | Confirms the link opened or reports refusal. |

## Console & telemetry

| Message | Direction | Payload | Description |
|---|---|---|---|
| `alto:log` | `frame → parent` | `{ type, level: "log" \| "info" \| "warn" \| "error" \| "debug", text: string, time: number, path: string }` | Forwards console output, uncaught errors, resource load failures, and unhandled rejections (clipped to 4000 chars). |
| `alto:error-report` | `frame / app → parent` | `{ type, report: { code: string, message: string, route: string } }` | Deduplicated runtime error reports (uncaught errors, rejections, `console.error`/`warn`, CSP violations, failed resources, nested embed load failures as `"embed-load-failed"`, plus manual `alto.reportError()`). Capped at 50 unique reports per page (`message` clipped to 300 chars). `@alto-os/host` forwards these to `forwardErrors` when configured. |
| `alto:perf-report` | `frame → parent` | `{ type, report: object }` | Web Vitals and slow-spot telemetry (`slow-spots.ts`), filed by Alto's shell under the frame's app. |
