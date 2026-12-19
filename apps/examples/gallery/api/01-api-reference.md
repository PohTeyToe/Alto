# API Reference

Alto's API reference is organized around the four public boundaries of the platform, written so both people and coding agents can verify each page directly against the implementation.

## Surfaces

| Surface | Scope | Status |
|---|---|---|
| [Frame Protocol](01-frame-protocol/01-frame-protocol-origins.md) | Iframe sandbox origins, `/__alto/*` endpoints, boot handshake, injected agent, capabilities, and shell `postMessage` wire protocol | Documented & verified |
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

For the Frame Protocol, the verifier parses the implementation files in `workers/sandbox/`, `packages/host/`, `packages/sdk/`, and `workers/dashboard/src/lib/` to extract every `alto:*` wire message and `/__alto/*` reserved endpoint, then compares that live surface against `gallery/api/01-frame-protocol/**/*.md`. It fails when a wire message or endpoint exists in code without documentation, when a documented message is stale, or when a cited source file no longer exists.
