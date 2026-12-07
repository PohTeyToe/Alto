# appOS, for an agent making an app

This folder is a read-only copy of what you need from appOS to make an app: its docs, its SDK and two example apps.
appOS itself can't be reached from here; the npm registry can. Copy what you use into your repository.

## What an appOS app is

One signed file, a `.swbn` web bundle: a static web page (`index.html` and its assets) and its web app manifest, and,
when the app keeps state on a server, a backend that runs in appOS's cloud as a **LiveWorker** (a Durable Object
class, one instance per file of the app). There is no other server.

- The page runs in a sandboxed frame on an origin of its own. It can fetch only its own files: no fetch, WebSocket or
  EventSource to another host. It reaches its LiveWorker through `appos-client` (`appos.liveWorkers`, its `fetch()`,
  `websocket()` and `call()`), which appOS relays with the person's sign-in.
- The manifest is the page's web app manifest (`<link rel="manifest" href="/manifest.json">`) with an `appos` object:
  `actors` names the LiveWorker classes and their module, `network` the hosts the backend may fetch. Read
  `docs/backend.md`, "The bundle".
- The LiveWorker's module is one bundled ES module (`backend.js`) that may import only `cloudflare:workers` and
  `node:*`. It keeps its data in its own SQLite (`this.ctx.storage.sql`). Read `docs/backend.md`, "Writing a backend".
- Statewire is how appOS apps sync state between the page and the LiveWorker: `appos-statewire/server`'s
  `statewireFile` serves a Statewire host from the LiveWorker, and `appos-statewire/client`'s `cloudTransport` is the
  page's transport to it.

## What is here

| | |
|---|---|
| `docs/` | appOS's docs: `backend.md` (bundles, LiveWorkers, the client SDK, limits), `host-contract.md`, `appos-cli.md` |
| `docs/spec/` | the spec: app files, signing, updates, the cloud, LiveWorkers |
| `packages/appos-client/` | the SDK the page uses (`appos`, `LiveWorker`, `backend`), TypeScript source |
| `packages/appos-statewire/` | Statewire for appOS: `./server` (`statewireFile`, `fileEvents`) and `./client` (`cloudTransport`), TypeScript source |
| `examples/baseline/` | an appOS app built in appOS's own repository: a Statewire host on a LiveWorker (`backend/src/`) and its page (`src/main.tsx`). Its build (`apps/static-app.vite.ts`) and its `workspace:` dependencies are that repository's |
| `examples/draw/` | an app that builds on its own: `vite.config.ts` builds the page and then `backend/index.ts` into `dist/backend.js` |
| `apps/static-app.vite.ts` | how appOS's own apps build (React, Tailwind, the backend bundled after the page) |
| `scripts/appos.mjs` | appOS's CLI: `node /appos/scripts/appos.mjs pack dist --no-build` packs a built folder into a `.wbn` and checks it |

The packages' sources are TypeScript with `exports` pointing at `src/`. Vite compiles them as they are: copy them
into your repository (for example `vendor/appos-client`) and depend on them with `file:` paths. `appos-statewire`
expects `statewire` (npm) as a peer.
