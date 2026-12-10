# A Next.js app

An unchanged Next.js app builds into an appOS app: set `adapterPath` in [next.config.ts](app/next.config.ts) to `@assistant-ui/appos/next`, and `next build` also writes `.next/appos/`, which [app/pack.ts](app/pack.ts) packs into `/apps/nextjs.wbn` with `pack()` from `@assistant-ui/appos/pack`.

- Prerendered pages and static files become files in the bundle.
- Route handlers (`app/src/app/api/hello/route.ts`) become the app's server. Inside appOS, signed in, they run in the appOS cloud; embedded on a site like this one, they run in the app's own page, on its own origin. Either way `fetch("/api/hello")` reaches them unchanged.
- Not yet: dynamic rendering, server actions and middleware. The build warns about each.
