# Without a bundler

Just HTML, a script, and a stylesheet, packed into `dist/app.wbn` as they are. The build in [package.json](app/package.json) is `alto-sdk pack .` from `@alto-os/sdk`: it packs the package's own folder, leaving out package.json, the lockfile and what .gitignore ignores, and gives the bundle a manifest named for the page's `<title>`. This page embeds the bundle with `<AltoApp src="/apps/pack.wbn" />`.

## Notes

The app started as `bases/static`. The agent was Claude Code (Opus 5.5) in Bakeoff's Run 64, on `@alto-os/sdk` 0.0.1. It started from Run 59, a run that wrote `bases/static` byte for byte (Alto's repository is private, so Bakeoff can't fetch it); the base has nothing to install, so no setup ran. It read the package's README, added the build script and left the page as it was. Runs 60 and 61 had been the same task on `@assistant-ui/appos` (0.0.40's `appos-pack`, then 0.0.44's `alto-sdk pack`). What differs here from what Run 64 left, so the app builds inside Alto's repo:

- `package.json` takes `@alto-os/sdk` from the workspace (`"workspace:*"`) instead of the run's `^0.0.1`; the Code tab shows it at main's published version.
- The app's `package-lock.json` is the run's, for a copy installed on its own; inside Alto's repo the workspace's lockfile holds its dependencies.
