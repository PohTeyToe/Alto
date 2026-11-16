# appOS Desktop

appOS in an Electron window, plus a built-in Terminal app that runs shells on
this Mac. A prototype.

## Run

```sh
pnpm desktop:install          # once: Electron, node-pty (own workspace, not the dashboard's)
pnpm dev & pnpm sandbox       # the dashboard (:10031) and the sandbox (:10032)
pnpm desktop:dev              # Electron on http://localhost:10031
pnpm desktop:demo             # Electron on the deployed demo instead
APPOS_URL=http://localhost:10141 pnpm desktop:dev   # any dashboard
```

`pnpm desktop:build` packages an unsigned macOS app at
`apps/desktop/dist/mac-arm64/appOS Desktop.app`. The packaged app opens the
deployed demo (`https://appos.assistant-ui.workers.dev`); `--url=<origin>` or
`APPOS_URL` overrides it. `pnpm desktop:smoke` starts it hidden, opens a
terminal through the real bridge, checks the shell answers, and quits.

## Terminal

Terminal is an app on Home (pinned after your apps). With none open it
starts one; otherwise its launcher lists the open terminals, with New. Each
terminal is a tab (Tabs layout) or a window (Canvas layout), running your
login shell (`$SHELL -l`) in your home directory, `TERM=xterm-256color` with
truecolor. Copy and paste are Cmd+C / Cmd+V; Cmd+K clears. Closing the tab or
window ends the shell; reloading or switching layouts reattaches with the
output so far. The icon only shows inside the desktop app (the bridge is there).

## Security

The only privileged capability is the shell, and only the appOS shell page can
reach it:

- `preload.cjs` exposes `window.apposDesktop` only when the top-level page is
  on the configured appOS origin. Preloads never run in subframes.
- `main.cjs` checks every IPC call again: it must come from the main frame of
  a window this app created, on the appOS origin. Anything else is dropped.
- `contextIsolation` and the renderer sandbox are on; `nodeIntegration` is
  off. Pages see only the small bridge, never Node or `ipcRenderer`.
- Apps run in sandboxed iframes on their own origins (`*.localhost:10032`,
  `*.apps.auiusercontent.com`). They cannot read the parent's globals, and the
  dashboard never forwards app messages to the bridge. The Terminal is shell
  UI (`src/terminal`), not an app bundle, so no app code ever holds a pty.
- `window.open` and links out open in the default browser.

Point `APPOS_URL` only at a dashboard you trust: whatever that origin serves
can open shells.
