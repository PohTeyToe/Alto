# Alto examples

Small Alto apps, each showing one idea of the API, in a gallery that runs every one embedded beside its full source.
Its Docs pages say what Alto is, why apps are files, how to embed one in a site and how a bundle is laid out, and
hold the spec for app authors and the essays.
The examples use two packages. An app imports [`@alto-os/sdk`](https://www.npmjs.com/package/@alto-os/sdk):
its SDK and the build tools (`alto()` for Vite, the Next.js adapter, `pack()`). A site that embeds apps imports
[`@alto-os/host`](https://www.npmjs.com/package/@alto-os/host): `<AltoApp>`, `embedApp` and
`./server`.
Inside this repository, the examples and gallery use both packages from the workspace. The gallery’s Code tab
and the ZIPs in [Alto docs](https://alto-os.com/docs) use the npm versions listed in
[`gallery/published.ts`](gallery/published.ts). A new version can land on main before npm makes it available.

Before updating the downloads, check that the release appears in `npm view @alto-os/host versions` or
`npm view @alto-os/sdk versions`. Update `gallery/published.ts` and run `pnpm explore:build` at the repository root.
Unzip a project from `workers/dashboard/dist/explore/docs/projects/` outside the workspace and follow its
README to test the install and build before landing the change.

## Edit the docs

Run `pnpm dev` at the repository root and open [localhost:10031/docs](http://localhost:10031/docs). Keep the page you’re writing open as you edit.

- The website and Examples app share Markdown in [`gallery/docs`](gallery/docs) and [`gallery/api`](gallery/api). Name an article `NN-slug.md` and start with one `# Title`. A slug is the public URL. Keep existing slugs and linked headings stable.
- For a guide, put its slug in the reading order in [`gallery/doc-pages.ts`](gallery/doc-pages.ts). API pages use folder order. Link to an article in the same tree with its relative Markdown path. Across trees, use a route like `#/app-sdk` or `#/app-sdk/startup-and-version`. The site generates links for HTML and downloadable Markdown.
- If you change a code block with a filename, check [the starter projects](../../workers/dashboard/explore/starters.ts). The ZIP uses that code verbatim. Keep working examples complete and check them outside the workspace against the packages on npm.
- Run `pnpm explore:build`, `pnpm -C apps/examples build` and `pnpm -C apps/examples api-coverage` at the root. Check the article in the browser, including narrow screens, and its Markdown at `/explore/docs/slug.md`. The generated files are in `workers/dashboard/dist/explore/`.

The [public docs](https://alto-os.com/docs) ship with the dashboard. [Publishing the separate gallery app](#deploy) is a different release.

## Why

The examples drive Alto's API design. Each one is written the way we'd want people to write Alto apps. Reading
them is how we find what's awkward: a cast an app shouldn't need, a type that can't be named, two ways to do one
thing. The next step is vetting each example's source and turning what it shows into API changes in Alto. A
problem an example exposes goes to that review; the example shows the API as it is, not a workaround.

Coverage keeps the examples honest about breadth: `pnpm coverage` lists which of the packages' public exports no
example uses yet.

## Run it

```sh
pnpm install      # at the repo's root: the gallery and every example are packages of Alto's workspace
cd apps/examples
pnpm dev          # packs every example's app, then serves the gallery on http://127.0.0.1:10195
```

The apps run in Alto's hosted sandbox (`https://{key}.apps.auiusercontent.com`), exactly as on a real site, so the
gallery needs the network.
`vite` doesn't rebuild apps: after changing one, run `pnpm apps` (or `pnpm apps <slug>`) and reload.

The gallery is also an Alto app: `pnpm build:app` packs it, every example's bundle inside, into
`dist-app/gallery.wbn`. Open that in Alto and each example runs as an app inside the gallery app, on an origin of its
own for that place, with storage of its own. Two things differ there. The examples' `/api/<route>` files are the app's
server (`gallery/app-server.ts`, `alto({ server })`), which Alto runs in its cloud or, without one, in the gallery's
page; Error reports works as on the site. And inside an app, an
embedded app's AI calls and permission asks go up to Alto, which asks you and counts the spend: the host page's own
`services`, `permissions`, `onPermissionRequest` and `spendLimit` answer none of them, so the AI, Permissions and spend
examples show Alto's AI and prompts rather than their own host's. Alto checks those AI calls against the gallery's own manifest, so
`public/manifest.webmanifest` lists `"ai"` in `alto.apis` itself.

The AI-through-your-backend example answers with a real model when the server has `ANTHROPIC_API_KEY`; without it,
it shows the "unavailable" error a keyless site gives.

## Layout

An example is one of two kinds, told by which folders it has:

- **An app alone** (`app/` only): the Alto app is the whole lesson. The gallery is its host, with
  `<AltoApp src="/apps/<slug>.wbn" />`. The Packing examples are this kind.
- **A host and an app** (`host/` and `app/`): the lesson is in the page that embeds the app (services, permissions,
  its own frame…), so the example has that page too. Every other example is this kind.

Either way the app is its own package, and so is the host: each has its own package.json, build and entry, and neither
imports the other's files. The host gets the app's bundle the way any site would, as a built file.

```
examples/
  01-packing/        a feature area: the sidebar's folders
    README.md        its title (the first "# " line) and one line on what it covers
    01-hello/        an example: an app alone
      README.md        title (the first "# " line) and what the example shows, rendered above it; a "## "
                       section after that (Notes) is for its readers here, not shown
      prompt.md        optional: what the agent that made it was asked (its Source tab)
      trajectory.json  optional: that agent's run, as a trajectory (its Source tab), which
                       `node scripts/trajectory.ts <session log> <area>/<example>` writes from a Claude Code log
      base.json        optional: what the agent started from (one of bases/, or a GitHub folder at a commit), and
                       the base's text of each file it changed, which `node scripts/base.ts <area>/<example>
                       bases/<name>` (or `<GitHub URL> <commit> [<folder>] [<ref>]`) writes; the Code tab then
                       highlights exactly what the agent changed
      app/             the Alto app, a package of its own
        package.json   its dependencies (Alto's packages from the workspace, "workspace:*"; its Code tab
                       shows the tested npm versions), and its scripts: dev, build, typecheck
                       (Without a bundler has only build)
        vite.config.ts alto() packs what vite build writes into dist/app.wbn, so dist/ holds the bundle
                       alone, and gives the page a manifest named for its <title> (a Next.js app instead
                       has a next.config.ts that sets Alto's adapter, which packs dist/app.wbn on next build)
        index.html     the page, and Tailwind (`@import "tailwindcss"`), which styles the app
        main.tsx, tsconfig.json, .gitignore; public/manifest.webmanifest only where the
                       manifest is the lesson (Look before running, Your own frame)
  04-ai/
    README.md
    01-ai/           an example: a host and an app
      README.md
      app/             the Alto app, as above
      host/            the page that embeds it, a package of its own
        package.json   its scripts: dev, build, build:app (builds ../app and copies its dist/app.wbn into
                       public/apps/<slug>.wbn), preview, typecheck
        index.html     the host page, which src/main.tsx renders
        vite.config.ts the page's build; with api/, it also serves the backend under vite
        src/host.tsx   what embeds the app: a React component as default export (or host.ts exporting
                       mount(el), for a host without React). The gallery runs it too.
        src/main.tsx   renders the host into the page
        api/           optional: the backend, <route>.ts served at /api/<route>
        tsconfig.json, .gitignore, src/index.css
bases/               the apps an example's agent starts from: react-vite/ (React, Vite and TypeScript at their
                     smallest), next/ (a Next.js App Router app at its smallest) and static/ (a page with no build),
                     plain folders outside the workspace, as anyone would copy them. Alto's repository is private,
                     so a Bakeoff run starts from one as a run that wrote it byte for byte (React and Vite's: Run 55;
                     A Next.js app's: Run 56; Without a bundler's: Run 59). A base's bakeoff.json names its setup,
                     the commands Bakeoff runs in it before the agent starts ({ "setup": ["pnpm install
                     --frozen-lockfile"] }: from its committed pnpm-lock.yaml, its package.json naming pnpm); static/
                     has none, as it has nothing to install
gallery/             the gallery site (Vite + React), its dev server routes and its Worker
  docs/              guides and tutorials, with screenshots in screens/ and gallery-only notes in 02-essays/
  api/               package, CLI and platform reference, checked by pnpm api-coverage
  icons/apps/        the app icons a Docs page's ```dock block shows, named for the app (vs-code.png)
scripts/             build-apps, coverage, api-coverage, shots, trajectory, base
```

Why folders rather than a field: the folders are the codebases, so what an example holds is what it is, and there is
nothing to keep in step.

In Alto's pnpm workspace, the gallery (this folder) and each example's app and host are packages of their own. The
examples are grouped by feature area, `examples/<nn>-<area>/<nn>-<slug>/`, and the sidebar is that tree: one folder
per area, each example a file in it. The numbers order areas and examples; the rest of an example's folder name is its
slug, unique across areas, in its URL (`#/hello`) and its bundle's (`/apps/hello.wbn`). `pnpm apps` runs each app's
own `build` and copies its `dist/app.wbn` into the gallery's `public/apps/` as `<slug>.wbn`. The gallery serves every
example's backend on one origin, so a route name (`/api/ai`) belongs to one example only.

An example opens on its App tab, the running app, in its own host page or, for an app alone, the gallery's. Beside it
is a Code tab per codebase, Code for an app alone, Host Code and App Code for a host and an app, each what a
fresh copy of that folder holds, as a tree beside the open file's code. A file in the URL (`#/ai/host/src/host.tsx`,
`#/hello/app/vite.config.ts`) opens its codebase's tab on that file. Each example's essential lines are highlighted,
and its tabs open on the first file that has some: for an example an agent made from a base (base.json), exactly the
lines it changed and the files it added; for the others, the lines it teaches, which `gallery/essentials.ts` names by
their text, so an edit can't move one onto another line. The trees are [`@pierre/trees`](https://trees.software)
and the code [`@pierre/diffs`](https://diffs.com)'s `File`, Pierre's Shiki-based viewer, light or dark with the page.
Last comes Source (`#/<slug>/source`), where the example came from, as a chat: the prompt it was made from as the
person's message, then the agent's turns under the model and effort it ran at, its words and its tool calls (shell
commands as lines after a terminal icon green or red by how they ended, folded by cmdfold; a click opens what came back), and
the run's totals at the end (`gallery/Transcript.tsx`, reading the run with @assistant-ui/trajectory's types); an example that
keeps neither says so. React and Vite keeps both: `bases/react-vite`, and a Bakeoff run that added Alto to it.

Each example's folder holds everything it uses, so it runs alone. An example that shows a host feature with another
example's app has a copy of that app (Asking for permission, The built-in dialog, Spend limit and Failing an AI call
have AI in an app's; Your own frame has Look before running's), and the AI examples' hosts each have the stand-in
model; a change to one goes to its copies too.

## Run one on its own

Copy an example's folder anywhere, set its `"workspace:*"` versions to npm's (as its Code tab in the gallery shows
them), then install each of its packages (`pnpm install` in `app/`, and in `host/` if it has one). A host and an app:

```sh
cd host
pnpm dev          # builds the app in ../app, copies its bundle into public/apps/, then serves the host page
pnpm build        # typechecks, builds the app, then the page into dist/
```

An app alone: `pnpm build` in `app/` writes its bundle, `dist/app.wbn`, for any site to serve and embed with
`<AltoApp src>`. `pnpm dev`, where the app has one, serves it as a plain site, outside Alto.


## Add an example

1. Pick one API idea, the way a person would learn it. If an existing example nearly covers it, extend that one.
2. Decide its kind: an app alone when the lesson is all in the app, a host and an app when it is in the page that
   embeds it.
3. Copy the example nearest to it into its feature area, `examples/<nn>-<area>/<nn>-<slug>/` (a new area is a folder
   with a README.md), and rename its packages (`alto-example-<slug>-app`, and `alto-example-<slug>-host` with the
   bundle's name, `/apps/<slug>.wbn`, in `host/package.json`'s `build:app` and `host/src/host.tsx`). Change its `README.md`, `app/` and `host/`. Copy what it needs from other examples, such as an
   app or `echo-model.ts`, rather than importing across folders.
4. Write it as you'd want people to copy it: no workarounds, no comments that restate the code. If the API makes
   that hard, keep the example honest and write the problem down for vetting.
5. Name its essential lines in `gallery/essentials.ts`: only the lines that teach the idea. An example an agent made
   from a base keeps its `prompt.md`, `trajectory.json` and `base.json` instead, and its highlights are what the
   agent changed.
6. `pnpm install` (at the root), `pnpm apps <slug>`, look at it in `pnpm dev` doing what its README says, then
   `pnpm coverage`.
   If coverage went up, `pnpm coverage --update` and commit `coverage.json`.

## Checks

- `pnpm coverage`: the exports of `@alto-os/sdk` and `@alto-os/host` (each package's
  `public-exports.json`, which Alto's pre-push check keeps equal to what it exports) against what `examples/` imports.
  It fails when the examples use a different set than `coverage.json` lists: an export dropped, or a baseline left
  stale. Alto's pre-push hook (`scripts/pre-push.sh`) runs it on every push to main, so a change
  to either package that breaks an example's use of it doesn't land. `pnpm typecheck` (the gallery, then each app and
  host by its own tsconfig.json) is there to run by hand.
- `pnpm api-coverage` (or `--json`): verifies `gallery/api/` against the live codebase (Frame Protocol wire messages
  and `/__alto/*` endpoints, plus `> **Sources:**` file citations), checks that Alto's code outside this app links only to
  its pages (`#/<slug>`) and cites only its files that are there (`--links-only`: that alone, which Alto's pre-push
  check runs), and reports coverage across Alto's four API surfaces.
- `node scripts/shots.ts <dir> <base URL>`: screenshots of every example's App and Code tabs, desktop (Chromium) and
  phone (WebKit).

## Deploy

[Alto examples](https://alto-os.com/a/did:web:appos.assistant-ui.workers.dev:mint:assistant-ui:examples) is also a standalone app (Mint store `assistant-ui`, app `examples`). Its ID still uses the original publisher domain. Add `#/<slug>` to open an article such as `#/what-is-alto`.

A change to a dependency such as `@alto-os/host` needs a new release of the app. To publish, run these commands from the repository root.

```sh
pnpm --dir apps/examples build:app
node apps/mint/cli/mint.ts deploy apps/examples/dist-app/gallery.wbn --app examples
node apps/mint/cli/mint.ts promote examples <deploy id>
```

Installed copies run the old build until you promote. Bakeoff's runner copies `gallery/docs/` into its agents' kit in
its own build.
