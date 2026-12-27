# @alto-os/cli

The `alto` command: run, sign and publish [Alto](https://alto-os.com) apps, and connect a terminal or a coding agent to
your Alto files.

```sh
npm install -g @alto-os/cli
alto --help
```

Needs Node.js 22.18 or later and npm, on macOS or Linux. To run it once without installing: `npx @alto-os/cli --help`.

**Docs:** https://alto-os.com/docs/cli

## How it updates

This package is small and rarely changes. The first time you run `alto`, it downloads the current release from
alto-os.com, checks its signature and keeps it in `~/.local/share/alto-cli` (or in `$XDG_DATA_HOME`). From then on the CLI
updates itself there, so you don't need to update this package. `alto update` does it now; `ALTO_AUTO_UPDATE=0` turns
automatic updates off.

Do you have an `alto` command from alto-os.com already? Keep it: it is the same CLI and updates itself too. To switch to
this package, run `npm rm -g alto-cli` first. Your sign-ins and settings stay; if you used `alto git-setup`, run it again.

To remove the CLI, run `npm rm -g @alto-os/cli` and delete `~/.local/share/alto-cli`.
