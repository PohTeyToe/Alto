# appOS, for an agent making an app

An appOS app is one bundle: a static page and its web app manifest, and, when the app keeps state on a server, a
backend that runs in appOS's cloud as a **LiveWorker** (a Durable Object class, one instance per file of the app).
There is no other server. Its page runs in a sandboxed frame that can fetch only its own files; it reaches its
LiveWorker through the SDK.

## Making one: a manifest, then a build

The SDK is `@assistant-ui/appos` on npm (its build tools are in it). Statewire for appOS, `appos-statewire`, isn't on
npm: install it from this folder, as a copy (`install-links`: a link to a folder outside the repository doesn't
build). Nothing else needs copying from here.

```sh
echo install-links=true > .npmrc
npm install @assistant-ui/appos statewire@0.37.0 @modelcontextprotocol/server react react-dom /appos/packages/appos-statewire
npm install -D vite @vitejs/plugin-react
```

`vite.config.ts`:

```ts
import react from "@vitejs/plugin-react";
import { appos } from "@assistant-ui/appos/vite";
import { defineConfig } from "vite";

export default defineConfig({ plugins: [react(), appos()] });
```

`public/manifest.json`, with each LiveWorker's source (leave out `appos` for an app with no backend):

```json
{
  "name": "Tic-tac-toe",
  "start_url": "/",
  "display": "standalone",
  "appos": { "actors": { "Game": { "main": "backend/index.ts" } }, "mcp": true }
}
```

Then `npx vite build`: it builds the page, bundles each LiveWorker's source into one module and names it in the
manifest, and packs it all into `dist/app.wbn`. `"mcp": true` makes each file an MCP server (the LiveWorker's
`onMcp`).

## The backend and the page

- The LiveWorker module exports its class (`export class Game extends DurableObject`, from `cloudflare:workers`) and
  keeps its data in its own SQLite (`this.ctx.storage.sql`).
- With Statewire: the LiveWorker serves a Statewire host with `statewireFile` from `appos-statewire/server`, and the
  page connects with `useStatewire` from `statewire` over `cloudTransport` from `appos-statewire/client`.
  `examples/baseline/` is a whole app this way: `backend/src/index.ts` and `host.ts`, and `src/main.tsx`.
- The page talks to appOS with `appos` from `@assistant-ui/appos`; `packages/appos-client/README.md` is its guide.

## What else is here

| | |
|---|---|
| `docs/` | appOS's docs for app authors: `01-spec/` (app files, cloud backends, LiveWorkers in `08-live-workers.md`, AI, connections, agents) |
| `examples/baseline/`, `examples/draw/` | two appOS apps from appOS's own repository (their builds and `workspace:` dependencies are that repository's: read them, don't copy them) |
| `packages/appos-statewire/` | Statewire for appOS, to install as above |
| `packages/appos-client/` | the SDK's guide and types, for reading: install `@assistant-ui/appos` from npm |
