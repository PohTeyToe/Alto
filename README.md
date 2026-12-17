# appOS

appOS is an OS on top of web app bundles. It runs signed apps on sandboxed origins, with optional cloud or self-hosted backends.

```sh
pnpm install
pnpm dev        # appOS on http://localhost:10031
pnpm sandbox    # app sandbox on :10032
```

Make an app with `pnpm app:new <name>`, run it with `pnpm app dev <name>`, ship it with `pnpm app publish <name>`.

Docs and example apps are in [apps/examples](apps/examples) and the [Examples app](https://appos.assistant-ui.workers.dev/a/did:web:appos.assistant-ui.workers.dev:mint:assistant-ui:examples).
