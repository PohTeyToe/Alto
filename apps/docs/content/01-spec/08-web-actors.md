# Web actors

```json
{
  "name": "Draw",
  "appos": {
    "actors": {
      "Board": { "main": "board.js" }
    }
  }
}
```

- The app manifest lists the app's actors: a name and the module that implements it.
- An actor is one instance of that class with its own state, addressed by an id.
- The app asks to create an actor. The host decides where it runs: the cloud, or a host of your own.
- The app code is the same wherever the actor runs, and only uses web standards.
- One authoritative actor per file. Clients talk to it; it orders every change.
- An app can be a viewer over several actors at once, e.g. a private board and a team board.
- Auth lives outside the app. The platform assigns roles and claims; the app decides what each claim may do.
- Sharing is an API: the app gets a link and designs its own share sheet.

## Declare them

- The name is the class the module exports, like `Board`.
- `main` is one bundled ES module in the bundle. It may import only `cloudflare:workers` and `node:*` ([Cloud backends](04-cloud.md)).
- For now every actor names the same `main`.
- `appos.actors` is the only form. A manifest without it has no actors.

## Use them

```js
import { appos } from "appos-cloud";

const { id, url } = await appos.actors.create("Board"); // the user owns it
const board = await appos.actors.open(id);
await board.call("add", stroke);

const mine = await appos.actors.list(); // [{ id, name, role, url }]
```

- `create(name, { placement })` takes `"auto"` (the default), `"cloud"` or `"local"`. It is a preference. appOS decides and says where the actor went.
- `"auto"` picks the cloud when the user is signed in, so others can join. Otherwise it picks this device's host.
- `"local"` fails with `no-local-host` when no host is paired.
- The id names the host and the class: `cloud-Board-<key>`, `local-Board-<key>`. Store it. `open(id)` finds the host.
- Only `create` makes an actor. An id that names none is `no-actor`.
- `url` opens the app on the actor, for anyone who holds a role in it.
- A connection has `call(method, ...args)`, `fetch(path)`, `websocket(path)` and `info()`.
- Open several ids to view several actors at once.

## Hosts

- **cloud**: the appOS cloud. Each actor is a Durable Object with its own SQLite ([Cloud backends](04-cloud.md)).
- **local**: a host on your own machine, like nomOS on a Mac. Its actors are yours alone and never touch the cloud.
- Not yet: peers, live sockets to local actors, sharing local actors.

### Local hosts

- Pair one in Settings → Local actor host: open the host's pairing link (`/settings#appos-host=<url>&k=<key>`; the key stays in the fragment), or paste its URL and key. The first account to pair owns the host.
- The shell calls the host at `<url>/appos-host/v1`. Every request carries the pairing key and an app token the cloud minted for this user and app.
- The host checks the token with the cloud's public keys (`GET /api/cloud/keys`). It never trusts roles the shell or the app sends. Its actors' claims are `{ app, user, roles: ["owner"] }`, the owner's.
- The host runs only code the app's signed bundle carries: it checks the bundle like the cloud does, under the DID the token names. One app's token never reaches another app's actors.
- Each actor has its own SQLite file and runs sandboxed: no network, no files but its own.
- Local placement needs a sign-in (the tokens come from the cloud).
- Not yet on local hosts: `schedule()`, `notify()`, alarms, streaming bodies.

## Claims

```js
import { DurableObject } from "cloudflare:workers";

export class Board extends DurableObject {
  add(stroke) {
    const { user, roles } = this.env.appos.identity;
    if (roles.includes("viewer")) throw new Error("Viewers can't draw.");
    const strokes = [...(this.ctx.storage.kv.get("strokes") ?? []), { ...stroke, by: user }];
    this.ctx.storage.kv.put("strokes", strokes);
  }
}
```

- Every call carries `{ app, user, roles }`. The platform verifies the user and assigns the role. The app never sees a token.
- Roles: `owner` (whoever created it), `editor`, `viewer`.
- The platform lets in anyone with a role. What each role may do is the app's call.
- A `fetch()` handler gets the same claims, and `x-appos-user` and `x-appos-roles` headers. Statewire commands read `this.caller.auth.roles`.

## Share

```js
const url = await appos.share(id, "viewer"); // the app's own share sheet shows it
await appos.actors.grant(id, appOSId, "editor");
await appos.actors.revoke(id, appOSId);

const board = await appos.actors.launched(); // opened from a link: joined, with its role
```

- `share(id, role)` makes a link that gives `role` (`editor` by default). Each role has its own key.
- Only the owner grants and revokes. Viewers can share only viewer links.
- There is no OS prompt. The app draws the sheet.
- No ownership transfer, no link rotation yet.

## Limits

The cloud's limits apply ([Cloud backends](04-cloud.md#limits)). 100 people hold roles in one actor.
