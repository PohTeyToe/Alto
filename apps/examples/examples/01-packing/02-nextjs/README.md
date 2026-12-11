# A Next.js app

An unchanged Next.js app builds into an appOS app: set `adapterPath` in [next.config.ts](app/next.config.ts) to `@assistant-ui/appos/next`, and `next build` also writes `.next/appos/` and packs it into a bundle, here `dist/app.wbn`, the path `APPOS_OUT` names in the app's [package.json](app/package.json) (default `app.wbn` in the app's folder). The example is the app alone: this gallery embeds that bundle like any other, with `<AppOSApp src>`.

- The adapter bundles with esbuild, which is in the app's devDependencies; a site that only embeds apps doesn't need it. esbuild runs without its install script: with pnpm 12, `allowBuilds: { esbuild: false }` in `pnpm-workspace.yaml`.

- Prerendered pages and static files become files in the bundle.
- Route handlers (`app/src/app/api/hello/route.ts`) become the app's server. Inside appOS, signed in, they run in the appOS cloud; embedded on a site like this one, they run in the app's own page, on its own origin. Either way `fetch("/api/hello")` reaches them unchanged.
- Not yet: dynamic rendering, server actions and middleware. The build warns about each.
