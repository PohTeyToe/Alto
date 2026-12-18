# A Next.js app

`next build` also packs this app into `dist/app.wbn`. A coding agent wrapped [next.config.ts](app/next.config.ts) in `withAppOS` from `@alto-os/sdk/next`. This page embeds the bundle with `<AppOSApp src="/apps/nextjs.wbn" />`.

## Notes

The app started as `bases/next`. The agent was Claude Code (Opus 5.5) in Bakeoff's Run 58. It started from Run 56, a run that wrote `bases/next` byte for byte (Alto's repository is private, so Bakeoff can't fetch it), with its dependencies installed from its lockfile before the agent began (`pnpm install --frozen-lockfile`, the base's `bakeoff.json`). What differs here from what the run left, so the app builds inside Alto's repo:

- `package.json` takes `@alto-os/sdk` from the workspace (`"workspace:*"`) instead of the run's `@assistant-ui/appos` `^0.0.40`; the Code tab shows it at main's published version.
- The app's `pnpm-lock.yaml` is the run's, for a copy installed on its own; inside Alto's repo the workspace's lockfile holds its dependencies.
- The trajectory writes email addresses (npm's maintainers, in the output of `npm view`) as `<email>`.
