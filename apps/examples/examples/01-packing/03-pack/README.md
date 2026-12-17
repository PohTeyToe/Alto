# Without a bundler

A plain page (HTML, a script, a stylesheet), made an appOS app by a coding agent (see Source). It added `appos-pack`, the command `@assistant-ui/appos` brings, as the build in [package.json](app/package.json), which packs the page's folder into `dist/app.wbn`, and a web app manifest; the Code tab highlights what changed. This page embeds it with `<AppOSApp src="/apps/pack.wbn" />`, and it runs in appOS's sandbox on its own origin.

## Notes

The app started as `bases/static`. The agent was Claude Code (Opus 5.5) in Bakeoff's Run 60. It started from Run 59, a run that wrote `bases/static` byte for byte (appOS's repository is private, so Bakeoff can't fetch it); the base has nothing to install, so no setup ran. The agent moved the page into `site/`, the folder it packs; the Code tab compares each moved file with the base's. What differs here from what the run left, so the app builds inside appOS's repo:

- `package.json` takes `@assistant-ui/appos` from the workspace (`"workspace:*"`) instead of `^0.0.40`; the Code tab shows it at main's published version.
- The app's `package-lock.json` is the run's, for a copy installed on its own; inside appOS's repo the workspace's lockfile holds its dependencies.
