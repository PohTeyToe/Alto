# A Next.js app

A small Next.js app, made an appOS app by a coding agent (see Source). It wrapped [next.config.ts](app/next.config.ts) in `withAppOS` from `@assistant-ui/appos/next`, so `next build` also packs the app into `dist/app.wbn`; the Code tab highlights what changed. This page embeds it with `<AppOSApp src="/apps/nextjs.wbn" />`, and it runs in appOS's sandbox on its own origin.

## Notes

The app started as `bases/next`. The agent was Claude Code (Opus 5.5) in Bakeoff's Run 47. It started from Run 40, a run that wrote `bases/next` byte for byte (appOS's repository is private, so Bakeoff can't fetch it), with the base's dependencies installed before the agent began (`npm install`, its `bakeoff.json`). What differs here from what the run left, so the app builds inside appOS's repo:

- `package.json` takes `@assistant-ui/appos` from the workspace (`"workspace:*"`) instead of `^0.0.40`; the Code tab shows it at main's published version.
- The run's `package-lock.json` is left out: appOS's workspace lockfile holds the app's dependencies.
- The trajectory writes email addresses (npm's maintainers, in the output of `npm view`) as `<email>`.
