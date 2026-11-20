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
- The app asks to create an actor. The host decides where it runs: this device, a cloud host, or a peer.
- The app code is the same wherever the actor runs, and only uses web standards.
- One authoritative actor per file. Clients talk to it; it orders every change.
- The host API creates actors and opens existing ones.
- An app can be a viewer over several actors at once, e.g. a private board and a team board.
- Auth lives outside the app. The platform assigns roles and claims; the app decides what each claim may do.
- Sharing is an API: the app gets a share call and designs its own share sheet.

## Declare them

- The name is the class the module exports, like `Board`.
- `main` is one bundled ES module in the bundle. In the cloud it may import only `cloudflare:workers` and `node:*` ([Cloud backends](04-cloud.md)).
- For now every actor names the same `main`.
- `appos.backend` (`{ main, classes }`) is the older form: each class is an actor. Both may appear; `backend` may then carry only `minClient`.

## Use them

```js
import { appos } from "appos-cloud";

const { id, url } = await appos.actors.create("Board"); // the user owns it
const board = await appos.actors.open(id);
await board.call("add", stroke);

const mine = await appos.actors.list(); // [{ id, name, role, url }]
```

- `create(name, { placement })` takes `"auto"` (the default), `"cloud"` or `"local"`. It is a preference. appOS decides and says where the actor went.
- `"auto"` picks the cloud when the user is signed in, so others can join. Otherwise it picks this device.
- `"local"` fails with `no-local-host` when this device has no actor host.
- The id names the host and the class: `cloud-Board-<key>`. Store it. `open(id)` finds the host.
- `url` opens the app on the actor, for anyone who holds a role in it.
- A connection has `call(method, ...args)`, `fetch(path)`, `websocket(path)` and `info()`.
- Open several ids to view several actors at once.

## Hosts

- **cloud**: the appOS cloud. Each actor is a Durable Object with its own SQLite ([Cloud backends](04-cloud.md)). A room from before actors is the actor `cloud-<Class>-<room>`.
- **local**: a host on this device. It plugs into appOS with `registerActorHost` and runs the same class with the same claims. appOS ships none yet.
- Not yet: peers, and live sockets to local actors.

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
const { links } = await appos.share({ actor: id, roles: ["editor", "viewer"] });
// [{ role: "editor", url }, { role: "viewer", url }]: the app's own share sheet shows them

await appos.share({ actor: id, users: [appOSId], roles: ["viewer"] });
await appos.actors.grant(id, appOSId, "editor");

const board = await appos.actors.launched(); // opened from a link: joined, with its role
```

- `share` gives `users` the first role at once, and makes one invite link per role.
- Each role has its own invite key. `board.rotateInvite(role)` ends older links for it.
- Only the owner grants, revokes and rotates. Viewers can share only viewer links.
- There is no OS prompt. The app draws the sheet.
- No ownership transfer yet.

## Limits

The cloud's limits apply ([Cloud backends](04-cloud.md#limits)). 100 people hold roles in one actor.
