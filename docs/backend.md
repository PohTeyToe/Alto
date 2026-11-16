# appOS cloud backends (v0)

A signed app bundle can carry backend code. The appOS cloud runs it for
signed-in assistant-ui users: one instance per user, or per shared room.
Each instance is sandboxed and has its own SQLite. Anonymous and local use of
appOS stays as it is, without backends.

The code lives in `cloud/` (the worker), `packages/appos-cloud` (the SDK
apps import), `packages/appos-statewire` (the recommended sync layer) and
`examples/draw` (the demo). The Docs app's "Cloud backends" page
(`apps/docs/content/04-cloud.md`) is the short version for app authors.

## How a request flows

```
app frame (https://<label>.apps.auiusercontent.com)
  │  fetch / SSE / WebSocket to /__appos/cloud/v1/…   (same origin, app token)
  ▼
appos-sandbox worker ──service binding──▶ appos-cloud AppEntry
                                            │ verifies the token, the host and Origin
                                            ▼
                                          AppRunner (Durable Object, one per instance)
                                            │ access, versions, quotas, logs
                                            ▼
                                          facet: the app's class (Worker Loader),
                                          its own SQLite, network per manifest

dashboard (https://appos.assistant-ui.workers.dev)
  /api/auth/*   aui-auth, origin client: "Sign in with assistant-ui"
  /api/cloud/*  ──service binding──▶ appos-cloud ShellEntry
                (app tokens, bundle upload and download, notifications)
```

- **AppEntry** takes requests from app frames only. **ShellEntry** takes
  requests from the dashboard only. Each one is a named entrypoint bound to
  one worker. The cloud worker has no route and no workers.dev URL.
- **AppRunner** is the supervisor. It owns the instance's records (owner,
  members, invite key, running version, pending upgrade, schedules) in its
  own SQLite. The app's class runs as a facet (`ctx.facets.get`), with a
  database the supervisor can't read and that can't read the supervisor's.
- **AppStore** has one instance per app DID. It holds verified bundles,
  keyed by the SHA-512 of the inner `.wbn`, plus room ownership for quotas.
- **KeyStore** holds the platform key (Ed25519) that signs app tokens.
- **Inbox** has one instance per user and holds the notifications apps sent.

## Choices and why

| Choice | Why |
|---|---|
| Cloud on the app's own origin (`/__appos/cloud/*`), through a service binding from the sandbox worker | Same origin for the frame, so no CORS. The host a request arrives on names the app, so the origin check is "host label = token label". The cloud worker is reachable only through bindings. |
| Separate entrypoints for app frames and the dashboard | An app frame can't mint tokens or upload bundles. The dashboard can't reach instances. |
| Bundles in Durable Object SQLite (1 MB chunks, 32 MB cap), not R2 | No extra product to enable and no wider CI token. The store is consistent per app, and the code sits next to the records that say it was verified. |
| Platform key generated inside a Durable Object | No secret to provision or rotate in CI. The key never leaves the cloud worker. |
| Backend version per instance, not per app | A newer client must not change a room other people use (see Versions). |
| Statewire over SSE (`StatewireHttp`) | Browsers can't send the app token as a WebSocket header. SSE requests carry it in `Authorization`. WebSockets still work for apps (the token rides the subprotocol). |
| Schedules run from the supervisor's alarm | Facets can't set alarms ("Facets currently cannot set alarms", in local workerd and on Cloudflare). |

Checked on Cloudflare itself on 2026-11-16, with a throwaway worker
(`appos-cloud-spike`, since deleted): Worker Loader `get`, facets with SQLite,
RPC into facets, loopback stubs with props passed into a facet, a
`globalOutbound` gateway, `globalOutbound: null`, SSE and hibernatable
WebSockets from a facet. `wrangler dev` runs all of it locally (wrangler
4.151). `wrangler dev --remote` doesn't support SQLite Durable Objects.

## The bundle

```json
{
  "name": "Draw",
  "version": "1.0.0",
  "appos": {
    "did": "did:web:simonfarshid.com:apps:draw",
    "backend": { "main": "backend.js", "classes": ["Board"], "minClient": "1.0.0" },
    "network": "none",
    "update": "https://simonfarshid.com/apps/draw/updates.json"
  }
}
```

- `backend.main`: one bundled ES module inside the bundle, at most 4 MB. It
  may import only `cloudflare:workers` and `node:*`; bundle everything else
  in (`examples/draw/vite.config.ts` shows how).
- `backend.classes`: 1 to 16 exported classes, each a `DurableObject`. A
  class is a kind of instance (`cloud.instance("Notes")`, `cloud.room("Board", name)`).
- `backend.minClient` (optional): older clients get "Update to join".
- `network`: `"none"` (the default) or up to 32 host names. A backend
  reaches https on those hosts only.
- It is signed with the rest of the bundle, so only the publisher sets it.

## Deploying

The dashboard uploads an app's bundle the first time the app asks for its
cloud. It checks the hash first and uploads only when the bundle is unknown.
The cloud runs the sandbox's own checks (`src/lib/swbn/verify.ts`, now shared):

1. a valid integrity block, every signature valid;
2. `appos.did` equals the `webBundleId`;
3. the DID's current keys include a signer (did:web and did:plc documents
   are fetched by the cloud);
4. `label(DID)` names the app;
5. a well-formed `appos.backend` whose main module exists.

Uploading only stores a bundle. It never changes what an instance runs.
Before code reaches the Worker Loader, the supervisor checks the stored
module's SHA-256 against the verified record. Loader ids are
`appos:<runtime version>:<bundle hash>`, so one isolate serves every
instance of one build.

## Writing a backend

```js
import { DurableObject } from "cloudflare:workers";

export class Notes extends DurableObject {
  async fetch(request) {
    const { user } = this.env.appos.identity;           // the verified caller
    return Response.json(this.ctx.storage.kv.get("notes") ?? []);
  }
  async add(text) {                                     // callable over RPC
    const notes = [...(this.ctx.storage.kv.get("notes") ?? []), text];
    this.ctx.storage.kv.put("notes", notes);
    return notes.length;
  }
  onSchedule(data) {}                                   // after env.appos.schedule()
  onUpgrade(from, to) {}                                // once, when a newer version takes over
}
```

`env.appos`, available from the first request on (not in the constructor):

| | |
|---|---|
| `identity` | `{ app, user }`: the app's DID and the verified user this code acts for. That is the caller in a request; the owner in a schedule. |
| `instance` | `{ kind: "user" \| "room", className, name, owner }` |
| `caller()` | The verified caller of this request, or undefined. |
| `version` | The backend version now running. |
| `schedule(delayMs \| Date, data)` | Runs `onSchedule(data)` later, through the supervisor's alarm. Returns an id. At most 100 pending, 16 KB of data each, a year ahead. |
| `cancelSchedule(id)` | |
| `notify({ title, body?, user? })` | Stores a notification for the owner, or for a member. The dashboard shows it under the account menu. 30 an hour. Web Push is a follow-up. |
| `members()` | Rooms: `{ owner, members }`. |

- Requests reach `fetch()` with the platform's `x-appos-user` header. The
  supervisor sets it and strips anything the frame sent.
- RPC: `POST …/_rpc { method, args }` calls a method of the class. Names
  starting with `_`, `constructor`, `fetch`, `alarm`, `webSocket*`,
  `onSchedule` and `onUpgrade` can't be called.
- The class has no bindings. `fetch()` goes through the gateway when the
  manifest lists hosts, and fails when it says `none`.

## Sign-in and tokens

Cloud backends need an assistant-ui account.

- **Dashboard:** "Sign in with assistant-ui" uses aui-auth as the **origin
  client** `https://appos.assistant-ui.workers.dev` (assistant-internal
  `docs/first-party-auth.md`, section 9). It needs no registered client. The
  Worker proves its origin with `AUI_ORIGIN_CLIENT_KEY`, a key the "Worker
  key" workflow (`.github/workflows/worker-key.yml`) registers with accounts
  and writes into the Worker. Accounts accepts that key only from that
  workflow, in this repository, in the `production` environment, through
  the `ORIGIN_WORKERS` rule in assistant-internal (PR
  https://github.com/assistant-ui/assistant-internal/pull/446). Until the
  key is there, the dashboard shows no sign-in and answers 503 on
  `/api/auth/*` and `/api/cloud/*` (except public bundle downloads).
- **Cookies:** the access and refresh tokens are host-only cookies
  (`__Host-aui.at`, `__Host-aui.rt`), which page scripts never see.
- **The cloud** verifies the access token itself on every ShellEntry call:
  JWKS, `typ` `at+jwt`, issuer, audience (the dashboard origin), user (not
  service, no actor). The user id is the token's `sub`, the accounts user
  id: opaque, the same on every device. That means multi-device works
  through accounts already.
- **App tokens:** the dashboard asks the cloud for one per app
  (`POST /api/cloud/token { app }`) and hands it to the app over postMessage,
  to the app's origin only. It is an EdDSA JWT signed by the platform key:

  `{ typ: "appos-app+jwt" } { iss: "appos-cloud", sub: <user id>, aud: <app DID>, lbl: <origin label>, scope: "instances", exp: +1 h }`

  Apps never see an assistant-ui token or any key.
- **AppEntry** accepts a request only when all of these hold:
  - the signature, type, issuer and lifetime check out;
  - the host's label is the token's `lbl` and equals `label(aud)`;
  - `Origin` names that same origin, when present (always on POST, CORS and
    WebSocket);
  - `Sec-Fetch-Site` is `same-origin`, when present.

## Instances and sharing

- `cloud.instance(Class)`: the caller's own instance, named
  `user / app / Class / user id`. Nobody else reaches it.
- `cloud.room(Class, name)`: a room, named `room / app / Class / name`.
  Whoever opens it first owns it. A user owns at most 50 rooms per app.
- Members: the owner adds and removes user ids (`_members`). Only the owner
  and members reach the room. Everyone else gets `403 not-member`.
- Invite key (`_invite`): members read the room's key, and the owner rotates
  it (`POST`). Rotating it ends every older link. `_join { key }` with the
  current key makes the caller a member. The comparison is constant time.
- Share links:

  `https://<dashboard>/a/<app DID>/<room>?h=<bundle hash>#k=<room key>`

  - `h` is the SHA-512 of the inner `.wbn`, hex. It is a hint: which build
    to fetch when the recipient has no copy. It is never a requirement.
  - `#k` stays in the fragment, so it never reaches a server log.
  - `cloud.shareLink(room)` builds one.

## Opening a link

The `/a/…` route resolves the bundle in this order. Every bundle is fully
verified (signature, the DID's keys, label, `appos.did`) before it runs:

1. **Installed.** It is used as is, unless the cloud says the link's build
   is newer; then that build is installed as an update first.
2. **The appOS cloud by hash.** Public and read-only:
   `GET /api/cloud/bundles/<did>/<hash>`. The dashboard checks the hash.
3. **The publisher's feed:** the DID document's
   `{ "type": "AppOSUpdates", "serviceEndpoint": ".../updates.json" }`
   service entry, highest version.

An app that isn't installed opens in a **temporary tab**. It runs on its
normal origin, but isn't on the home screen. The tab has an Install button;
installing keeps the same origin and data. The first open of an unknown app
shows a sheet: the publisher (verified, Unsigned or Unverified publisher), the
cloud use, and the network hosts its backend may reach. Later opens skip
the sheet. A temporary app nobody opens for 7 days drops off the list; its
origin's local data stays until the user removes it from the browser.

If the user is signed out, the app's own sheet says "Sign in with
assistant-ui to join". Sign-in returns to the link with its `#k` (kept in
sessionStorage across the redirect).

## Versions

"Newer" means a higher `appos.build` everywhere below
(`src/lib/swbn/release.ts`). Apps without builds compare dot-versions, and
any build is newer than any of those. `version` is display text.

**One origin, one active version per device.** The sandbox already refuses
to run a build older than one its origin ran. The share-link path never
installs an older build over an installed one.

Frontend: `appos.version`, `appos.previousVersion` and
`appos.onUpgrade(from, to)`, which runs once on the first launch after an
update. Keep local data versioned: an IndexedDB `version` with
`onupgradeneeded`, or a schema key in localStorage that `onUpgrade` migrates.

**Backend: each instance runs one version and decides on upgrades itself.**

- The first client's build starts the instance.
- Every request carries the client's version, build and hash
  (`x-appos-client-version`, percent-encoded; `x-appos-client-build`;
  `x-appos-client-hash`). Clients of any build connect; an older or equal
  client is served by the running build.
- If a newer client connects, the host checks its trusted feeds: the
  running version's `appos.update` (the stable channel; other channels in
  `appos.channels` are not trusted for upgrades), and its DID document's
  `AppOSUpdates` service entries. The host fetches these itself and never
  reads a feed a client sends (including the newer bundle's own
  `appos.update`). If the client's build is listed, the host upgrades by
  itself. It uses the copy it
  holds when the feed entry's `hash` matches; otherwise it fetches the
  entry's `src` and verifies it. `appos publish` writes `hash` into
  `updates.json`.
- Not listed, or no feed:
  - **Rooms:** the upgrade waits for the owner. The newer client gets
    `409 upgrade-pending`: "This room runs Draw 1.1.0; the room owner must
    approve 1.2.0". The owner sees "Room wants to update Draw to 1.2.0 (not
    in the published feed)" with Approve and Deny (`room.open()`, or
    `_upgrade`). If denied, the room keeps its version and the requester gets
    `upgrade-denied`. A request for a newer version replaces a denied one.
    Older or equal clients keep working throughout.
  - **A user's own instance:** the user is the owner, so their newer client
    approves it implicitly.
- Every upgrade:
  - must be signed by a key the instance trusts: the DID's current keys
    include the signer, and the signer is pinned or endorsed by a pinned key
    (`checkIdentity` with the running identity; no takeover in the cloud);
  - must be a higher build. Nothing moves an instance to a lower one;
  - restarts the facet with the new class, then calls `onUpgrade(from, to)`.
- If the running version's `minClient` (a build number, or a dot-version
  for apps without builds) is above the client's build, the
  client gets `426 update-required` with the running hash. The SDK's "Update
  to join" sheet fetches that build from the cloud, installs it as a
  verified update, and reloads.
- Statewire rooms also negotiate their wire version (`Statewire-Version`,
  `Statewire-Protocol`) on top of this.

## The client SDK (`appos-cloud`)

```ts
import { appos } from "appos-cloud";

const cloud = await appos.cloud();            // throws CloudError "signed-out" (and shows the sheet)
cloud.user;                                    // the user's id
const mine = cloud.instance("Notes");
await mine.call("add", "milk");                // RPC
await mine.fetch("/list");                     // the class's fetch()
const ws = await mine.websocket("/live");
const room = cloud.room("Board", "kitchen");
await room.open();                             // info; shows the owner a waiting upgrade
await room.join(key);
await cloud.share(room, otherUserId);          // owner: add a member
const url = await cloud.shareLink(room);       // copy and send
await room.rotateInvite();                     // old links stop working
appos.launchRoom();                            // { room, key } when a share link opened the app
appos.onUpgrade((from, to) => migrate(from, to));
```

The SDK asks the shell over postMessage (`appos:hello`, `appos:cloud-token`,
`appos:share-link`, `appos:sign-in`, `appos:update-from-cloud`). The shell
answers only frames it opened, on their own origin. The SDK shows its own
sheets for sign-in, "Update to join", a pending upgrade, and the owner's
Approve and Deny.

## Statewire, the recommended sync (`appos-statewire`)

Backends are generic; Statewire is the default for shared state.

```ts
// backend
import { StatewireRoom, durable } from "appos-statewire/server";
const BoardHost = resource((restored) => {
  const [state] = useStatewireState(() => restored ?? { strokes: [] });
  const commands = useStatewireCommands({ add(stroke) { state.strokes.push(stroke); } });
  return durable(state, commands);
});
export class Board extends StatewireRoom((restored) => BoardHost(restored)) {}

// frontend
const { state, commands } = useStatewire({ transport: cloudTransport(room) });
```

- `StatewireRoom` is `@statewire/cloudflare`'s `StatewireDurableObject`.
  Its `authorize` returns `{ user }` from the verified caller, so commands
  read `this.caller.auth.user`. The snapshot persists in the instance's
  SQLite (1 s debounce).
- `cloudTransport(instance)` is `StatewireHttp` on `<instance>/sw`. It adds
  the app token and the build headers to every request, `/frames`
  included, because Statewire sends only its lease there. It shows the
  SDK's sheets on cloud refusals.
- No API gaps needed an adapter beyond that: facets have the DO
  storage and WebSocket APIs `@statewire/cloudflare` uses.

## Quotas and limits

| | |
|---|---|
| Request body from a frame | 1 MB |
| CPU per invocation of app code | 5 s (`limits.cpuMs`) |
| Subrequests per invocation | 50 |
| Instance storage (facet SQLite) | 64 MB; above it, writes get 507 (checked every 25 writes) |
| Rooms a user owns per app | 50 |
| Members per room | 100 |
| Bundles kept per app | 50 |
| Backend module | 4 MB; bundle 32 MB |
| Schedules | 100 pending per instance |
| Notifications | 30 per instance per hour; 100 kept per user |

## Logs

- The supervisor logs one JSON line per request: app, kind, class, call,
  status and ms. It also logs upgrades, refusals and joins.
- App `console.*` output and exceptions reach Workers Logs through a tail
  (`Tail`).

## Security tests

These run in CI under `wrangler dev`, against a mock accounts issuer.
`tests/cloud/api.spec.ts` and `tests/unit/cloud.test.ts` cover:

- a token for app A used from app B's origin, or with another site's
  `Origin`, gets 403;
- forged, edited or garbage tokens get 401;
- unsigned bundles, tampered bundles, and bundles whose manifest names
  another DID are refused; an unknown hash never runs;
- lower versions: deploy verification refuses a rollback, and an instance
  never moves down;
- a non-member can't reach a room, and a wrong key or a rotated key is
  refused;
- network `none` can't fetch, and an allowlist blocks other hosts and plain
  http;
- RPC can't call platform or lifecycle methods;
- upgrades: an unlisted member upgrade is held for the owner; deny keeps the
  old version; approve upgrades; a listed version upgrades itself; a feed
  the client brings is ignored; a new key the instance doesn't trust is
  refused.

`tests/cloud/draw.spec.ts` (browser, three contexts):

- sign-in;
- Draw installed and drawn on;
- a second tab in sync;
- a share link opened signed out and without installing, then sign-in,
  join and live strokes both ways;
- Install;
- another user's own board stays separate;
- a wrong `#k`, a rotated key, and a bad or unknown build hash.

## Out of scope in v0

- **Local mode** (the backend running in the browser for offline or
  anonymous use).
- **Web Push:** `notify()` stores notifications for the dashboard.
- **Takeover in the cloud:** a backend whose keys changed without
  endorsement can't upgrade existing instances.
- **Platform key rotation:** it lives in `KeyStore`, and rotating it signs
  everyone's apps out of their tokens (an hour at most).
- **Deleting instances and rooms,** and per-app usage dashboards.

## Operating

```sh
export CLOUDFLARE_ACCOUNT_ID=5c52327048f352f85fb041947c406ab4
pnpm cloud:deploy        # before the sandbox and the dashboard (they bind to it)
pnpm test:cloud          # the cloud suites, local
```

- CI deploys the cloud, then the sandbox, then the dashboard. The smoke
  check includes `https://ci-smoke.apps.auiusercontent.com/__appos/cloud/v1/health`.
- The CI token (Workers Scripts Edit, Workers Routes Edit) covers the cloud
  worker, its Durable Objects, the Worker Loader binding and secrets. No new
  scopes are needed.
- Production sign-in: the `ORIGIN_WORKERS` rule (assistant-internal#446)
  is live, and the "Worker key" workflow registered the first key on
  2026-11-16. It rotates monthly (the 1st, 04:41 UTC); run it by hand for a
  leaked key. Without `AUI_ORIGIN_CLIENT_KEY`, the dashboard falls back to
  no sign-in.
- Live checks after a deploy: `APPOS_LIVE=1 pnpm exec playwright test -c playwright.cloud.config.ts --project live`.
