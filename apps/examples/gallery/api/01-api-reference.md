# API Reference

Alto's API reference is organized around the platform's public boundaries, written so both people and coding agents can verify each page directly against the implementation.

The iframe boundary is split into two distinct layers: the **Frame Protocol** (the browser-agnostic `postMessage` contract between a running app frame and its shell/host) and the **Web Sandbox Shim** (the browser-compatibility layer that isolates, boots, verifies, and maintains `.wbn` bundles on top of standard web browsers).

## Surfaces

| Surface | Scope | Status |
|---|---|---|
| [File format](#/file-format) | Signed Web Bundle (`.wbn` b2) byte layout, `integrity` and `signature` sections, verification, and range delivery | Documented |
| [Frame Protocol](01-frame-protocol/01-frame-protocol-runtime.md) | App ↔ shell/host runtime contract: session handshake, reveal/lifecycle, navigation, telemetry, capabilities, and shell requests | Documented & verified |
| [Web Sandbox Shim](02-web-sandbox-shim/01-web-shim-origins.md) | Web-platform sandbox implementation: per-app origins, `/__alto/*` endpoints, Service Worker, boot handshake, updates/erase, migrations, companion origins, and Safari storage shims | Documented & verified |
| App SDK (`@alto-os/sdk`) | The `alto` API inside an app's iframe, plus Vite/Next.js/pack build tools (`packages/sdk/public-exports.json`) | Planned |
| Host API (`@alto-os/host`) | Embedding apps in any website: `<AltoApp>`, `embedApp`, `loadBundle`, `stageApp`, `keepSalt`, and `./server` (`packages/host/public-exports.json`) | Planned |
| CLI (`alto`) | Command-line interface for packing, signing, running, and attaching agents (`packages/cli`) | Planned |

## Agent verification & coverage

Every API Reference page names its ground-truth repository files in a **Sources** header and uses exact wire names (`alto:*`) and endpoint paths (`/__alto/*`).

Run the coverage verifier from `apps/examples`:

```sh
pnpm api-coverage          # check documented coverage against the codebase
pnpm api-coverage --json   # machine-readable report for coding agents
```

The verifier parses the live implementation files in `workers/sandbox/`, `packages/host/`, `packages/sdk/`, and `workers/dashboard/src/lib/` to extract every `alto:*` wire message and `/__alto/*` reserved endpoint, then checks coverage separately for both `gallery/api/01-frame-protocol/` and `gallery/api/02-web-sandbox-shim/`. It fails when a wire message or endpoint exists in code without documentation, when a documented message is stale, or when a cited source file no longer exists.
