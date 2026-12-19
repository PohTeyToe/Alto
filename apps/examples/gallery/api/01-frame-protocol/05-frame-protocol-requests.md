# Capabilities & Requests

> **Sources:** `packages/sdk/src/index.ts`, `packages/sdk/src/language-model.ts`, `packages/host/src/embed.ts`, `workers/dashboard/src/lib/sandbox.ts`, `workers/dashboard/src/lib/sdk-requests.ts`, `workers/dashboard/src/lib/embeds.ts`

Once an app is running, `@alto-os/sdk` communicates with its parent (`window["alto:parent"]`) using three wire patterns.

## Wire conventions

1. **Request / Reply (`ask`):** App posts `{ type, id, ...payload }` (optionally transferring `ArrayBuffer` or `MessagePort`). Parent responds with `{ type: "${type}:reply", id, ...result }` or `{ type: "${type}:reply", id, error: string, message?: string, ...details }`.
2. **One-way notification (`tell`):** App or parent posts `{ type, ...payload }` with no `id` and no reply.
3. **Streamed `MessagePort` channel (`shellPort`):** App creates a `MessageChannel`, posts `{ type }` with `[port2]`, and exchanges framed request/stream/abort messages over `port1`.

### Gating & embed fallback

- **Manifest APIs (`alto.apis`):** Requests mapped in `API_OF` (files, install, sign-in, AI, microphone) fail immediately with `error: "not-declared"` if the app's signed manifest omits that API.
- **User activation:** `alto:open-settings`, `alto:share-sheet`, and `alto:sign-in-redirect` require recent user activation inside the iframe (`error: "needs-user-gesture"`).
- **Read-only embeds:** Frames embedded with `role: "viewer"` (`alto.embedFile`) reject mutating requests with `error: "read-only"`.
- **Site embeds (`@alto-os/host`):** An embedding website answers `alto:hello`, `alto:ai`, `alto:permission`, `alto:open-settings`, `alto:voice`, `alto:log`, and `alto:error-report` (and forwards `alto:ai` / `alto:permission` upward when itself nested inside an app). Any other `alto:*` message carrying a `MessagePort` or `id` receives `error: "unavailable"` immediately so the app never waits out its timeout.

## Capabilities (Alto shell & `@alto-os/host`)

| Message | Pattern | Payload / Reply | Description |
|---|---|---|---|
| `alto:ai` | `app → parent` (`[port2]`) | Streamed `LanguageModelV4` call over `MessagePort` | Runs a language model call through the host's AI service, subject to permission and daily spend limits. Nested embeds forward the port to their parent. |
| `alto:voice` | `app → parent` (`[port2]`) | Event stream (`{ event, ... }`) over `MessagePort` | Requests speech transcription (`microphone` capability). `@alto-os/host` replies with `error` (`code: "unavailable"`) and `end`. |
| `alto:permission` / `alto:permission:reply` | `app ↔ parent` (`ask`) | `{ cap, request?: boolean }` → `{ state: "granted" \| "denied" \| "prompt" }` | Queries or prompts for a capability (`"ai"`, `"clipboard"`, `"microphone"`, `"local-network"`, or a connection provider such as `"github"` / `"atproto"`). |
| `alto:open-settings` / `alto:open-settings:reply` | `app ↔ parent` (`ask`) | `{}` → `{}` | Opens Alto's Settings dialog (requires user gesture; no-op reply on `@alto-os/host`). |

## Backend & live files (Alto shell)

| Message | Pattern | Payload / Reply | Description |
|---|---|---|---|
| `alto:backend` / `alto:backend:reply` | `app ↔ shell` (`ask`, `[port2]`) | `{}` → `{}` (or `error: "no-cloud"`) | Establishes the authenticated backend RPC `MessagePort` (`serveBackend`) for LiveWorker and app-server calls. Pipelined so the first call does not wait for the reply. |
| `alto:access` | `shell → app` (`tell`) | `{ actor: string, role: Role \| null }` | Pushed by the shell whenever a backend response updates or revokes the user's role on a LiveWorker. |
| `alto:live-file` / `alto:live-file:reply` | `app ↔ shell` (`ask`, `[port2]`) | `{}` → `{ url: string }` (or `error: "not-live"`) | Attaches a `MessagePort` to the current collaborative live file (`serveLiveFile`). |
| `alto:share-file` | `app ↔ shell` (`ask`) | `{ data: unknown }` → `{ url: string, created: boolean }` | Creates or updates a shareable live file link. |
| `alto:share-sheet` | `app ↔ shell` (`ask`) | `{ actor?: string }` → `{}` | Opens the shell's Share sheet for a file (requires user gesture). |
| `alto:new-grain` | `app ↔ shell` (`ask`) | `{}` → `{ file: string, kind: "local" \| "cloud" }` | Opens the shell's New dialog for this app and returns the created live file ID. |
| `alto:open-grain` | `app ↔ shell` (`ask`) | `{ file: string }` → `{}` | Switches to or opens another of this app's live files by ID. |
| `alto:move-file` | `app ↔ shell` (`ask`) | `{}` → `{ actor?: string }` | Compatibility query returning the file's `actor` after `alto:hello` migrated a local file to a host. |
| `alto:removed-done` | `app → shell` (`tell`) | `{ ids: string[] }` | Acknowledges that the app deleted local data for the removed file IDs reported in `alto:hello`. |

## Files & storage (Alto shell)

| Message | Pattern | Payload / Reply | Description |
|---|---|---|---|
| `alto:files-list` | `app ↔ shell` (`ask`) | `{ folder?: string }` → `{ files: AppFile[] }` | Lists this app's own reachable files (optionally within a folder). |
| `alto:files-recent` | `app ↔ shell` (`ask`) | `{ limit?: number }` → `{ files: AppFile[] }` | Returns this app's recently opened files. |
| `alto:files-open` | `app ↔ shell` (`ask`) | `{ multiple?: boolean, kind?: string }` → `{ ids: string[], workspace?: string }` | Opens the shell's file picker for this app. |
| `alto:files-new` | `app ↔ shell` (`ask`) | `{ kind?: string }` → `{ actor: string }` | Opens the shell's New file dialog and returns the new LiveWorker actor ID. |
| `alto:files-open-address` | `app ↔ shell` (`ask`) | `{ address: string }` → `{}` | Opens one of this app's own files by address. |
| `alto:files-all` | `app ↔ shell` (`ask`) | `{}` → `FileIndex` | Privileged (Files app only): lists indexed files and folders across all apps and hosts. |
| `alto:files-open-in` | `app ↔ shell` (`ask`) | `{ key: string }` → `{}` | Privileged (Files app only): opens an indexed file in its owning app. |
| `alto:files-do` | `app ↔ shell` (`ask`) | `{ op, key?, host?, folder?, name?, parent?, id?, from?, into?, files? }` → op-specific result | Performs file/folder operations (`rename`, `move`, `delete`, `share` for own files; plus `fork`, `trash`, `restore`, `purge`, `new`, `empty`, `mkdir`, `folder`, `rmdir` for the Files app). |
| `alto:files-close-open-web` | `app ↔ shell` (`ask`) | `{ key: string }` → `{}` | Privileged (Files app only): closes a file's open-web access. |
| `alto:open-web` | `app ↔ shell` (`ask`) | `{}` → `{ url?: string, ... }` | Prompts the user to open the current cloud file to the open web. |
| `alto:storage` | `app ↔ shell` (`ask`) | `{ bytes: number }` → `{ ... }` | Prompts the file's owner to grant additional blob storage quota on its host. |

## Connections, sign-in & DBAT (Alto shell)

| Message | Pattern | Payload / Reply | Description |
|---|---|---|---|
| `alto:connections` | `app ↔ shell` (`ask`) | `{ op: "list" \| "add" \| "remove" \| "fetch", ... }` → op result | Manages and proxies requests through declared `alto.connections` (`github`, `atproto`, or `custom` servers) without exposing credentials to the iframe. |
| `alto:sign-in` | `app ↔ shell` (`ask`) | `{}` → `{}` | Prompts the user to sign in to Alto. |
| `alto:sign-in-redirect` / `alto:sign-in-redirect:reply` | `app ↔ shell` (`ask`) | `{ url: string }` → `{}` (then navigates top tab) | Starts a host-owned DBCR sign-in at `/dbcr/<appDid>/start` after user confirmation (requires `"sign-in"` API and user gesture). |
| `alto:dbat-broker` | `app ↔ shell` (`ask`) | `{ host?: string, actor?: string }` → `{ dbat?: BrokerInfo }` | Looks up the DBAT token broker for a file's host on first direct backend call. |
| `alto:dbat-build` | `app ↔ shell` (`ask`) | `{ host?: string, actor?: string, again?: boolean }` → `{ hash: string }` | Requests the current app build hash deployed on a DBAT host. |
| `alto:dbat-connect` | `app ↔ shell` (`ask`) | `{ host?: string, actor?: string }` → `{ connected?: boolean, offline?: boolean }` | Prompts the user to connect an external host so it can issue DBAT tokens. |

## Nested embeds & selection (Alto shell)

| Message | Pattern | Payload | Description |
|---|---|---|---|
| `alto:embed` | `app → shell` (`tell`) | `{ id: string, rect: DOMRect, ...target }` | Asks the shell to mount another app's page or file (`alto.embed` / `alto.embedFile`) overlaid at `rect` (one level deep). |
| `alto:embed-end` | `app → shell` (`tell`) | `{ id: string }` | Unmounts an embedded child frame by `id`. |
| `alto:embed-size` | `child ↔ shell ↔ parent` (`tell`) | `{ height: number }` (child → shell) / `{ id: string, height: number }` (shell → parent) | Reports an embedded page's content height (clamped `0..100000`) to its parent slot. |
| `alto:selection` | `parent ↔ shell ↔ child` (`tell`) | `{ selection: Selection \| null }` | Syncs the active text/address selection from an embedding app down to its embedded child frames. |

## Shell UI, device persistence & updates (Alto shell)

| Message | Pattern | Payload / Reply | Description |
|---|---|---|---|
| `alto:set-title` | `app ↔ shell` (`ask`) | `{ title: string }` → `{}` | Sets the current tab or file title shown by the shell. |
| `alto:badge` | `app → shell` (`tell`) | `{ count: number }` | Updates the app's numeric badge count in the shell UI. |
| `alto:check-update` | `app ↔ shell` (`ask`) | `{}` → `{ status: string, version?: string, build?: number, error?: string }` | Checks for and reports available app updates. |
| `alto:install` | `app ↔ shell` (`ask`, `[bundle]`) | `{ bundle: ArrayBuffer }` → `{ app: { name: string, did: string } }` | Prompts the user to install a signed `.wbn` bundle (requires `"install"` API) and opens it. |
| `alto:keep` | `app → shell` (`tell`) | `{ ...entries }` | Mirrors ephemeral per-device strings into the shell's storage to survive Safari's cross-site storage eviction. |
| `alto:keep-ask` / `alto:keep-ask:reply` | `app ↔ shell` (`ask`) | `{ keys?: string[] }` → `{ values: Record<string, string> }` | Reads back mirrored strings kept by `alto:keep` (or `error: "unavailable"`). |
| `alto:keep-key` | `app → shell` (`tell`) | `{ key: unknown }` | Stores an opaque per-device key for this app and signed-in user in the shell's storage (never exported or transmitted by the shell). |
| `alto:keep-key-ask` / `alto:keep-key-ask:reply` | `app ↔ shell` (`ask`) | `{}` → `{ key: unknown \| null }` | Retrieves the device key stored by `alto:keep-key` for this app's origin (or `error: "unavailable"`). |
