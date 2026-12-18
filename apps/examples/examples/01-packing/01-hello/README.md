# React and Vite

`vite build` packs this app into `dist/app.wbn`. A coding agent added `alto()` to [vite.config.ts](app/vite.config.ts). This page embeds the bundle with `<AltoApp src="/apps/hello.wbn" />`.

## Notes

The app started as `bases/react-vite`. The agent was Claude Code (Opus 5.5) in Bakeoff's Run 62, on `@alto-os/sdk` 0.0.1. It started from Run 55, a run that wrote `bases/react-vite` byte for byte (Alto's repository is private, so Bakeoff can't fetch it), with its dependencies installed from its lockfile before the agent began (`pnpm install --frozen-lockfile`, the base's `bakeoff.json`). What differs here from what the run left, so the app builds inside Alto's repo:

- `package.json` takes `@alto-os/sdk` from the workspace (`"workspace:*"`) instead of the run's `0.0.1`; the Code tab shows it at main's published version.
- `vite.config.ts` calls the plugin `alto()`, main's name for 0.0.1's `appos()`, which the run used (the transcript shows it as `alto()`).
- The run also left a `pnpm-workspace.yaml` that exempts `@alto-os/sdk@0.0.1` from pnpm's minimum release age (it was hours old); it isn't here, as the version is past it now.
- The app's `pnpm-lock.yaml` is the run's, for a copy installed on its own; inside Alto's repo the workspace's lockfile holds its dependencies.
- The trajectory writes email addresses (npm's maintainers, in the output of `npm view`) as `<email>`.
