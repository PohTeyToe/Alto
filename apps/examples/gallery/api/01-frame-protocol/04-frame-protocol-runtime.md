# Runtime & Navigation

> **Sources:** `workers/sandbox/src/inject.ts`, `packages/sdk/src/parent-origin.ts`, `workers/dashboard/src/lib/sandbox-frame.ts`, `workers/dashboard/src/lib/frame-pinch.ts`, `packages/host/src/loader.ts`, `packages/host/src/embed.ts`

Every HTML document served by the sandbox Service Worker has the sandbox agent (`altoAgent`) injected at the top of `<head>` with a per-response CSP nonce and the `data-alto-agent` attribute. It runs before any app script.

## Frame verification & parent binding

Before allowing the page to execute, `altoAgent` verifies who framed it:

1. Top-level pages (`window.parent === window`) and same-origin child iframes of the app itself return immediately with no shell bridge.
2. Otherwise, the agent checks `window.name` for `alto-frame:<token> <parent>` where `<token>` matches `sessionStorage["appos:frame-token"]` and `<parent>` matches the origin recorded by boot.
3. On a direct `/__alto/open` load (no prior boot page), it falls back to `location.ancestorOrigins[0] === parent` (Chromium/WebKit) and writes `window.name` so subsequent reloads stay verified.
4. If verification fails, it posts `alto:empty` to `*`, calls `window.stop()`, clears the document, and throws.

Once verified, the agent exposes the checked parent origin on `window`:

| Symbol | Location | Meaning |
|---|---|---|
| `alto:parent` | `window["alto:parent"]` (non-writable) | Checked parent origin string. Read by `@alto-os/sdk`'s `parentOrigin()` so the SDK never trusts an unverified parent. |
| `alto:unchecked` | `NO_CHECKED_PARENT` (`parent-origin.ts`) | Sentinel returned by `parentOrigin()` when `script[data-alto-agent]` is present in the DOM yet `window["alto:parent"]` was not set (the agent did not run). Causes all SDK requests to fail with `"no-shell"`. |
| `alto:boot` | `id` on preflight `alto:hello` | Request ID used by the agent's `<head>` preflight `alto:hello` (`preflight: true`); its promise is attached to `window["alto:hello"]` for `@alto-os/sdk` to consume on startup. |

## Session handshake (`alto:hello`)

| Message | Direction | Payload | Description |
|---|---|---|---|
| `alto:hello` | `agent / app → parent` | `{ type, id: string, preflight?: boolean, acks?: boolean }` | Sent automatically by the injected agent on `<head>` preflight (`id: "alto:boot"`, `preflight: true`) and/or by `@alto-os/sdk` on startup (`acks: true` when the app handles `removed` files via `alto:removed-done`). |
| `alto:hello:reply` | `parent → agent / app` | `{ type, id: string, did: string, name?: string, version: string, build?: number, grain?: LiveFile, removed?: string[], markSpace?: number, embedded?: { app: { did, name }, role?: "viewer" }, selection?: EmbeddedSelection \| null, site?: true, dbat?: BrokerInfo, preflightSkipped?: true }` | Identifies the app, host environment (`site: true` for `@alto-os/host` embeds), active live file (`grain`), deleted local files (`removed`), shell chrome inset (`markSpace`), embed context, and optional DBAT broker. |

## Navigation, history & input

| Message | Direction | Payload | Description |
|---|---|---|---|
| `alto:location` | `agent → parent` | `{ type, path: string, owned: boolean, state?: unknown, push?: boolean }` | Sent on initial load and on every `history.pushState`, `history.replaceState`, `popstate`, and `hashchange`. When `owned` is `true`, `pushState` is rewritten to `replaceState` so the shell owns browser history entries. |
| `alto:own-history` | `parent → agent` | `{ type, own: boolean }` | Toggles shell-owned history mode in the injected agent; triggers an immediate `alto:location` report. |
| `alto:navigate` | `parent → agent` | `{ type, path: string, state?: unknown }` | Navigates the running app to a same-origin path (`/a?b#c`; rejects external URLs and `/__alto/*`). Updates `history` and dispatches `popstate` (and `hashchange` if the hash changed). |
| `alto:pinch-in` | `parent → agent` | `{ type, x: number, y: number, deltaY: number, deltaMode?: number }` | Forwards a trackpad pinch gesture captured by the parent over the iframe as a synthetic `ctrlKey` `WheelEvent` at `(x, y)` inside the app. |
| `alto:open-external` | `app → parent` | `{ type, id: string, url: unknown }` | Requests opening an external `https:` URL off the parent's origin in a new top-level window. Handled synchronously in `sandbox-frame.ts` to preserve user activation. |
| `alto:open-external:reply` | `parent → app` | `{ type, id: string, error?: "rate-limited" \| "bad-request", message?: string }` | Confirms the link opened or reports refusal. |

## Console & telemetry

| Message | Direction | Payload | Description |
|---|---|---|---|
| `alto:log` | `agent → parent` | `{ type, level: "log" \| "info" \| "warn" \| "error" \| "debug", text: string, time: number, path: string }` | Forwards wrapped `console.*` output, uncaught `error` events, resource load failures, and `unhandledrejection` events (message clipped to 4000 chars). |
| `alto:error-report` | `agent / app → parent` | `{ type, report: { code: string, message: string, route: string } }` | Deduplicated runtime error reports (uncaught errors, rejections, `console.error`/`warn`, CSP violations, failed resources, nested embed load failures as `"embed-load-failed"`, plus manual `alto.reportError()`). Capped at 50 unique reports per page (`message` clipped to 300 chars). `@alto-os/host` forwards these to `forwardErrors` when configured. |
| `alto:perf-report` | `agent → parent` | `{ type, report: object }` | Web Vitals and slow-spot telemetry collected by `slow-spots.ts`, filed by Alto's shell under the frame's app. |
