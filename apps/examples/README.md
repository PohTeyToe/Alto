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
  01-hello/
    README.md      title (the first "# " line) and what the example shows, rendered above it
    host.tsx       the page that embeds the app: a React component as default export
                   (or host.ts exporting mount(el), for a host without React)
    app/           the appOS app: a Vite site with index.html, public/manifest.webmanifest and a
                   vite.config.ts whose appos() packs it into public/apps/<slug>.wbn, or a Next.js app
                   with next.config.ts, which scripts/build-apps.ts packs with pack()
    api/           optional: the example's backend, <route>.ts served at /api/<slug>/<route>
gallery/           the gallery site (Vite + React), its dev server routes and its Worker
scripts/           build-apps, coverage, shots
tests/             every example in a real embed (Playwright)
vendor/appos-client
```

The number in a folder's name orders the gallery; the rest is the example's slug, in its URL (`#/hello`) and its
bundle's (`/apps/hello.wbn`). An example opens on its App tab, the running app; its Source tab shows the example's
files as a tree beside the open file's code. A file in the URL (`#/hello/app/main.tsx`) opens Source on that file.

Each example's folder holds everything it uses, its app's CSS and a stand-in model included, so its Source tab is the
whole example. A README link into another example's folder (`../03-ai/app/main.tsx`) opens that example's Source.

## Add an example

1. Pick one API idea, the way a person would learn it. If an existing example nearly covers it, extend that one.
2. Make `examples/<nn>-<slug>/` with a `README.md` and a `host.tsx`, and an `app/` unless the host embeds another
   example's app (its README then links to that app's `main.tsx`). Copy what it needs from other examples, such as an
   `app.css` or `echo-model.ts`, rather than importing across folders.
3. Write it as you'd want people to copy it: no workarounds, no comments that restate the code. If the API makes
   that hard, keep the example honest and write the problem down for vetting.
4. Add a test to `tests/examples.spec.ts` that does what the README says.
5. `pnpm apps <slug>`, look at it in `pnpm dev`, then `pnpm typecheck`, `pnpm test` and `pnpm coverage`. If coverage
   went up, `pnpm coverage --update` and commit `coverage.json`.

## Checks

- `pnpm coverage`: the exports of the installed `@assistant-ui/appos` (each entry's declaration file, read from
  `node_modules`, so it matches the published version) against what `examples/` imports. It fails when the examples
  use a different set than `coverage.json` lists: an export dropped, or a baseline left stale. CI runs it on every
  push (`.github/workflows/check.yml`), with `pnpm typecheck` and `pnpm test`.
- `pnpm test:e2e`: every example, built and served as in production on its own port (10295), in Chromium, and light
  and dark in WebKit too. `BASE_URL=<url>` tests a gallery already running. On demand in CI (`gh workflow run e2e.yml -R assistant-ui/appos-examples`).
- `node scripts/shots.ts <dir> <base URL>`: screenshots of every example, desktop (Chromium) and phone (WebKit).

## Deploy

The gallery is a Cloudflare Worker with static assets (`wrangler.jsonc`): `pnpm build && pnpm build:worker`, then
`wrangler deploy`. The Worker answers each example's `/api/` routes (`gallery/worker.ts`); everything else is
`dist/`. Optionally `wrangler secret put ANTHROPIC_API_KEY` for real AI answers.

## appos-client

`@assistant-ui/appos` (the host side) is on npm; `appos-client`, what an app imports to reach its shell (AI,
`LanguageModel`, `reportError`), isn't yet. `vendor/appos-client` is a copy of appOS's `packages/appos-client` from the
commit that released `@assistant-ui/appos` 0.0.4 (assistant-ui/appOS@c2d71e3a), so the apps import it by its real name. It
goes once appos-client is published.
