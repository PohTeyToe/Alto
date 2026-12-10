# appOS examples

Small appOS apps, each showing one idea of the API, in a gallery that runs every one embedded through
[`@assistant-ui/appos`](https://www.npmjs.com/package/@assistant-ui/appos) beside its full source.

## Why

The examples drive appOS's API design. Each one is written the way we'd want people to write appOS apps. Reading
them is how we find what's awkward: a cast an app shouldn't need, a type that can't be named, two ways to do one
thing. The next step is vetting each example's source and turning what it shows into API changes in appOS. A
problem an example exposes goes to that review; the example shows the API as it is, not a workaround.

Coverage keeps the examples honest about breadth: `pnpm coverage` lists which of the package's public exports no
example uses yet.

## Run it

```sh
pnpm install
pnpm dev          # packs every example's app, then serves the gallery on http://127.0.0.1:10195
```

The apps run in appOS's hosted sandbox (`https://{key}.apps.auiusercontent.com`), exactly as on a real site, so the
gallery needs the network, and Chromium or Safari (Firefox lacks `location.ancestorOrigins`, which embeds need).
`vite` doesn't rebuild apps: after changing one, run `pnpm apps` (or `pnpm apps <slug>`) and reload.

The AI-through-your-backend example answers with a real model when the server has `ANTHROPIC_API_KEY`; without it,
it shows the "unavailable" error a keyless site gives.

## Layout

```
examples/
  01-hello/          a whole Vite app, which runs copied out of this repo ("Run one on its own")
    README.md        title (the first "# " line) and what the example shows, rendered above it
    package.json     its dependencies, at published versions, and its scripts: dev, build, build:app, preview
    index.html       the host page, which src/main.tsx renders
    vite.config.ts   the host page's build; with api/, it also serves the backend under vite
    tsconfig.json
    .gitignore
    src/
      host.tsx       what embeds the app: a React component as default export (or host.ts exporting
                     mount(el), for a host without React). The gallery runs it too.
      main.tsx       renders the host into the page
      index.css      the page's own look
    app/             the appOS app: a Vite site with index.html, public/manifest.webmanifest and a
                     vite.config.ts whose appos() packs it into ../public/apps/<slug>.wbn, or a Next.js
                     app whose next.config.ts sets appOS's adapter, which packs it there on next build
    api/             optional: the backend, <route>.ts served at /api/<route>
gallery/             the gallery site (Vite + React), its dev server routes and its Worker
scripts/             build-apps, coverage, shots
tests/               every example in a real embed (Playwright)
vendor/appos-client
```

The repo is a pnpm workspace: the gallery at the root, and each example a package of its own. The number in a
folder's name orders the gallery; the rest is the example's slug, in its URL (`#/hello`) and its bundle's
(`/apps/hello.wbn`). `pnpm apps` runs each example's own `build:app` and copies its bundle into the gallery's
`public/apps/`. The gallery serves every example's backend on one origin, so a route name (`/api/ai`) belongs to one
example only; `pnpm test` checks.

An example opens on its App tab, the running app; its Source tab shows the example's files, what a fresh copy of its
folder holds, as a tree beside the open file's code. A file in the URL (`#/hello/app/main.tsx`) opens Source on that
file. The tree is [`@pierre/trees`](https://trees.software) and the code
[`@pierre/diffs`](https://diffs.com)'s `File`, Pierre's Shiki-based viewer, light or dark with the page.

Each example's folder holds everything it uses, so it runs alone. An example that shows a host feature with another
example's app has a copy of that app (Asking for permission, Spend limit and Failing an AI call have AI in an app's;
Your own frame has Look before running's), and the AI examples each have the stand-in model; `pnpm test` checks the
copies match.

## Run one on its own

Copy an example's folder anywhere, then:

```sh
pnpm install
pnpm dev          # builds the app in app/, then serves the host page
pnpm build        # typechecks, builds the app, then the page into dist/
```

Two things to know for a plain copy today:

- The Next.js example (12-nextjs) has esbuild in its devDependencies, which appOS's Next.js adapter bundles with, and
  pnpm 12 fails its install at esbuild's install script until the project answers it. esbuild runs without the
  script: `allowBuilds: { esbuild: false }` in a `pnpm-workspace.yaml` (as this repo's) answers it, or
  `pnpm approve-builds`. The other examples install no esbuild.
- `appos-client` isn't on npm yet ("appos-client" below), so the examples whose app imports it (AI in an app
  through Error reports) install only beside this repo's copy, for instance with
  `overrides: { appos-client: "file:<this repo>/vendor/appos-client" }` in a `pnpm-workspace.yaml`.

## Add an example

1. Pick one API idea, the way a person would learn it. If an existing example nearly covers it, extend that one.
2. Copy the example nearest to it to `examples/<nn>-<slug>/`, so it has the whole Vite app, and rename its package
   (`appos-example-<slug>`) and its bundle (`/apps/<slug>.wbn`, in `app/vite.config.ts` and `src/host.tsx`). Change
   its `README.md`, `src/host.tsx` and `app/`. Copy what it needs from other examples, such as an app or
   `echo-model.ts`, rather than importing across folders; a copied app goes in `COPIES` in
   `scripts/examples.test.ts`.
3. Write it as you'd want people to copy it: no workarounds, no comments that restate the code. If the API makes
   that hard, keep the example honest and write the problem down for vetting.
4. Add a test to `tests/examples.spec.ts` that does what the README says.
5. `pnpm install`, `pnpm apps <slug>`, look at it in `pnpm dev`, then `pnpm typecheck`, `pnpm test` and
   `pnpm coverage`. If coverage went up, `pnpm coverage --update` and commit `coverage.json`.

## Checks

- `pnpm coverage`: the exports of the installed `@assistant-ui/appos` (each entry's declaration file, read from
  `node_modules`, so it matches the published version) against what `examples/` imports. It fails when the examples
  use a different set than `coverage.json` lists: an export dropped, or a baseline left stale. CI runs it on every
  push (`.github/workflows/check.yml`), with `pnpm typecheck` (the gallery, then each example by its own
  tsconfig.json) and `pnpm test`.
- `pnpm test:e2e`: every example, built and served as in production on its own port (10295), in Chromium, and light
  and dark in WebKit too. `BASE_URL=<url>` tests a gallery already running. On demand in CI (`gh workflow run e2e.yml -R assistant-ui/appos-examples`).
- `node scripts/shots.ts <dir> <base URL>`: screenshots of every example's App and Source tabs, desktop (Chromium) and
  phone (WebKit).

## Deploy

The gallery is a Cloudflare Worker with static assets (`wrangler.jsonc`): `pnpm build && pnpm build:worker`, then
`wrangler deploy`. The Worker answers each example's `/api/` routes (`gallery/worker.ts`); everything else is
`dist/`. Optionally `wrangler secret put ANTHROPIC_API_KEY` for real AI answers.

## appos-client

`@assistant-ui/appos` (the host side) is on npm; `appos-client`, what an app imports to reach its shell (AI,
`LanguageModel`, `reportError`), isn't yet. `vendor/appos-client` is a copy of appOS's `packages/appos-client` from the
commit that released `@assistant-ui/appos` 0.0.4 (assistant-ui/appOS@c2d71e3a), so the apps import it by its real name.
The examples name it by its version there, `0.0.1`, and the workspace links this copy in (`linkWorkspacePackages`). It
goes once appos-client is published.
