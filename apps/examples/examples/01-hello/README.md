# Hello

The smallest appOS app: a web page with a manifest, packed into a bundle and shown with `<AppOSApp src>`.

- `app/` is an ordinary Vite + React site. `appos()` from `@assistant-ui/appos/vite`, in its [vite.config.ts](app/vite.config.ts), packs what `vite build` writes into `/apps/hello.wbn`.
- `host.tsx` is the whole embedding: one element, one URL. The bundle is unsigned, so its URL on this site is its identity.
- The app runs on its own origin in appOS's sandbox, so this page and the app can't read each other's DOM or storage.
