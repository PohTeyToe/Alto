# Hello

The smallest appOS app: a web page with a manifest, packed into a bundle and shown with `<AppOSApp src>`.

- This folder is the whole site: a Vite page that embeds the app, and the app in `app/`, an ordinary Vite + React site of its own. `npm run dev` builds the app, then serves the page.
- `appos()` from `@assistant-ui/appos/vite`, in the app's [vite.config.ts](app/vite.config.ts), packs what `vite build` writes into `public/apps/hello.wbn`, which the page loads from `/apps/hello.wbn`.
- [src/host.tsx](src/host.tsx) is the whole embedding: one element, one URL. The bundle is unsigned, so its URL on this site is its identity.
- The app runs on its own origin in appOS's sandbox, so this page and the app can't read each other's DOM or storage.
