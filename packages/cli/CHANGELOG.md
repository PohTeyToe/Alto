# alto-cli

The Alto site serves the newest build, and an installed CLI updates itself to it, also when the version stays the same:
`alto update` says when the one you have was built.

## 0.1.6, built from Dec 27, 2026

- `alto sign app.wbn` writes `app.signed.wbn` beside it and leaves `app.wbn` as it is; to overwrite it as before, pass `--in-place`.
- The first `alto attach` in a terminal asks before it installs the Claude Code plugin and the `board` command, and
  elsewhere it installs nothing; `alto setup` installs them at any time.
- `alto secrets` says which names an upload set and removed, and stops when there is no secret to send; `--clear` removes
  them all.
- `alto drive`, `alto session`, `alto secrets`, `alto git-setup` and updates use https://alto-os.com, as everything else
  did. A computer signed in only at https://appos.assistant-ui.workers.dev goes on with that sign-in.
- `alto git-setup` changes only its own Git settings for the address and prints them; git signs in at alto-os.com too.
- `alto sign` says how to add the manifest link an app is missing.
- `alto publish` says where to add a missing `version`, also when Vite or Next.js wrote the manifest.
