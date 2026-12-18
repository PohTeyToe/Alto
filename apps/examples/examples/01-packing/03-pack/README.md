# Without a bundler

Just HTML, a script, and a stylesheet, packed into `dist/app.wbn` as they are. The build in [package.json](app/package.json) is `alto-sdk pack .` from `@assistant-ui/appos`: it packs the package's own folder, leaving out package.json, the lockfile and what .gitignore ignores, and gives the bundle a manifest named for the page's `<title>`. This page embeds the bundle with `<AppOSApp src="/apps/pack.wbn" />`.

## Notes

The app started as `bases/static`. The agent was Claude Code (Opus 5.5) in Bakeoff's Run 60. It started from Run 59, a run that wrote `bases/static` byte for byte (Alto's repository is private, so Bakeoff can't fetch it); the base has nothing to install, so no setup ran. What differs here from what the run left, so the app builds inside Alto's repo and shows the pack CLI as it is now:

- The run moved the page into `site/` and wrote `site/manifest.webmanifest` (and its `<link>`), because `appos-pack` then couldn't pack the package's own folder or make a manifest; since `@assistant-ui/appos` 0.0.41 it does both, so the page stays where the base has it and the build is `alto-sdk pack . --out dist/app.wbn` (the command `appos-pack` became in 0.0.42). The transcript is still that run's.
- `package.json` takes `@assistant-ui/appos` from the workspace (`"workspace:*"`) instead of `^0.0.40`; the Code tab shows it at main's published version.
- The app's `package-lock.json` is the run's, for a copy installed on its own; inside Alto's repo the workspace's lockfile holds its dependencies.
