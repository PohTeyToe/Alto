# @assistant-ui/appos-host

## 0.0.7

### Docs say who may embed as the sandbox enforces it (AUI-35)

Any https site, or http on `localhost` or `127.0.0.1`, may embed an app, in browsers that expose
`location.ancestorOrigins`; the GUIDE, the code comments and the messages now say so, and name this package. No change
in behavior.

## 0.0.6

### The host side of `@assistant-ui/appos` 0.0.5, under its own name (AUI-843)

`embedApp`, `loadBundle`, `aiGateway` and the host types (`.`), `<AppOSApp>` (`./react`), and `aiResponse`,
`aiErrorResponse` and `readErrorReports` (`./server`), as `@assistant-ui/appos` 0.0.5 had them. `@assistant-ui/appos`
is now the app side (its SDK and build tools); its changelog has this package's history until 0.0.5.
