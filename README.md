# Alto

Alto is an OS on top of web app bundles. It runs signed apps on sandboxed origins, with optional cloud or self-hosted backends.

```sh
pnpm install
pnpm dev        # Alto on http://localhost:10031
pnpm sandbox    # app sandbox on :10032
```

Run one app from `apps/` in dev mode:

```sh
pnpm app dev <name>     # its dev server, e.g. pnpm app dev clock
pnpm app:stub <name>    # its page with a local stand-in for Alto and its backend
```

Make an app with `pnpm app:new <name>`, ship it with `pnpm app publish <name>`.

Docs and example apps are in [apps/examples](apps/examples) and the [Examples app](https://alto-os.com/a/did:web:appos.assistant-ui.workers.dev:mint:assistant-ui:examples).
