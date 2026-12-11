# Without a bundler

`pack({ dir, out })` from `@assistant-ui/appos/pack` packs any folder into a bundle: here a hand-written page, with no framework and no build step. The Vite plugin and the Next.js adapter call the same function on what their builds write.

- The folder needs an `index.html` at its root; it is also served at `/`. Everything else in it, the [manifest](app/site/manifest.webmanifest) included, goes in as it is.
- [pack.ts](app/pack.ts) is the whole build: `npm run build` runs it with Node and writes `dist/app.wbn`.
- `out` can name the file by its contents: `"[hash]"` in it becomes the first 12 hex digits of the bundle's SHA-256, which the result also returns.
