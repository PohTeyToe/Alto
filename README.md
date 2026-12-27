# Alto

[Open Alto](https://alto-os.com) · [User guides](https://alto-os.com/docs) · [Build an app](https://alto-os.com/docs/build-an-app) · [API reference](https://alto-os.com/docs/app-sdk)

Alto runs web apps from signed bundles. Each app runs in a sandbox. A file can have its own backend, data and list of people who can use it, on Alto cloud or a host of your own.

Alto is in [alpha](https://alto-os.com/docs/alpha). Start with a small project.

- **Try Alto.** [Make a board](https://alto-os.com/docs/first-board) in your browser. [Sign in to keep it on another device](https://alto-os.com/docs/sign-in).
- **Make an app.** [Start in Alto](https://alto-os.com/docs/build-in-alto) or [build a Vite app from an empty folder](https://alto-os.com/docs/local-development). Neither requires this checkout.
- **Embed an app.** [Put a counter on a website](https://alto-os.com/docs/embed-an-app) using React or plain JavaScript.

## Work on Alto itself

Use Node.js 26 and pnpm. From the repository root, run the following.

```sh
pnpm install
pnpm dev
```

Open [Alto](http://localhost:10031) or [the docs](http://localhost:10031/docs). To open apps, also run `pnpm sandbox` in a second terminal. It serves the sandbox on port 10032.

Sign-in on a local checkout is currently for team members. Signed out, you can still use Canvas and Stickies on Home. Their data stays in this browser.

### Run one app

For an app under [`apps/`](apps), substitute its directory name.

```sh
pnpm app:stub draw    # Page and backend with a local stand-in for Alto
pnpm app dev clock    # Page alone
```

### Add an app to this repository

Sign in with `node apps/mint/cli/mint.ts login`, then run `pnpm app:new <name>`. Mint creates and holds the app’s signing key. Once the app is on main, `pnpm app publish <name> --first` releases it.

### Work on the docs and packages

The [guides](apps/examples/gallery/docs) and [reference](apps/examples/gallery/api) feed the website and [Examples app](https://alto-os.com/a/did:web:appos.assistant-ui.workers.dev:mint:assistant-ui:examples). [How to edit and check the docs](apps/examples/README.md#edit-the-docs).

Workspace apps import [`@alto-os/sdk`](packages/sdk) and [`@alto-os/host`](packages/host) from source. Use `pnpm client:build` and `pnpm host:build` for the compiled packages. The [npm workflow](.github/workflows/npm-publish.yml) publishes new 0.0.x patch versions from main. The [downloadable projects](apps/examples/gallery/published.ts) track published versions separately.
