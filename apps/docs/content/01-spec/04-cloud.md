# Cloud backends

An app can carry its own backend in its signed bundle. appOS runs it in the cloud for each signed-in user, or for each shared room. Every instance has its own SQLite and is sandboxed: it reaches only the hosts the app declares, and other apps and users can't read its data. Backends need a sign-in with assistant-ui. Without one, apps run as before, on the device only.

## Declare it

```json
{
  "name": "Draw",
  "version": "0.0.1",
  "appos": {
    "did": "did:web:simonfarshid.com:apps:draw",
    "build": 2,
    "backend": { "main": "backend.js", "classes": ["Board"] },
    "network": "none"
  }
}
```

- `main` is one bundled ES module in the bundle. It may import only `cloudflare:workers` and `node:*`.
- `classes` are the Durable Object classes it exports. Each is a kind of instance.
- `appos.actors` (`{ "Board": { "main": "backend.js" } }`) is the newer form of the same declaration ([Web actors](08-web-actors.md)). The cloud runs both the same way.
- `network` is `"none"` (the default) or a list of hosts the backend may reach over https.
- `minClient` (optional, in `backend`): a build number. Older builds of the app are asked to update before they connect.

## Write it

```js
import { DurableObject } from "cloudflare:workers";

export class Notes extends DurableObject {
  async add(text) {
    const { user } = this.env.appos.identity;
    const notes = [...(this.ctx.storage.kv.get("notes") ?? []), { text, user }];
    this.ctx.storage.kv.put("notes", notes);
    return notes.length;
  }
  list() {
    return this.ctx.storage.kv.get("notes") ?? [];
  }
}
```

- `env.appos.identity` is `{ app, user, roles }`: the app's DID, the user the cloud verified, and their roles in this instance (`owner`, `editor` or `viewer`). Apps never handle keys or sign-in tokens.
- `env.appos.schedule(ms, data)` runs `onSchedule(data)` later. `env.appos.notify({ title })` shows a notification in the account menu.
- Methods are callable from the app. Names starting with `_`, and `fetch`, `onSchedule` and `onUpgrade`, are not.

## Use it from the app

```js
import { appos } from "appos-cloud";

const cloud = await appos.cloud();         // the signed-in user
const notes = cloud.instance("Notes");     // theirs alone
await notes.call("add", "milk");

const room = cloud.room("Board", "kitchen"); // shared; the first to open it owns it
const link = await cloud.shareLink(room);  // others join with it
```

## The backend has no URL

`fetch()` never reaches a backend, whatever URL it gets. A link, a message or another site can't be turned into a call to your app's private backend. The backend is reached through a handle:

```js
import { backend } from "appos-cloud";

const res = await backend.fetch("/instance/Notes/list");   // the class's fetch()
const ws = await backend.connect("/room/Board/kitchen/live");
```

Paths name an instance: `/instance/<Class>/…` for the user's own, `/room/<Class>/<name>/…` for a room. `cloud.instance()`, `cloud.room()` and `cloudTransport()` use the handle for you.

The handle is a channel to appOS, not a network request. appOS adds the app's token and its build, and sends the request on. The app never sees the token.

Backends follow the same rule. They reach appOS through `env.appos`, never through a host name. `network` can't list appOS's own hosts.

## Share rooms

- A room is an actor: `cloud-<Class>-<room>` ([Web actors](08-web-actors.md)). `appos.actors.create()` makes one with a fresh key.
- Whoever opens a room first owns it. The owner adds members by their appOS ID (in the account menu), or shares a link. Members are editors unless the owner grants `viewer`.
- A share link opens the room as a file, in a tab, for anyone: no install step. It lands in Recent; Add to Home keeps it. Its room key stays in the `#` part of the link.
- New, in an app's launcher, makes a new room when the user is signed in. The app reads it from `appos.grain().room` ([App files](01-app-files.md)).
- Deleting a cloud file removes it from this device. The room and its data stay in the cloud for its members.
- `room.rotateInvite()` makes a new key. Older links stop working.

## Sync with Statewire

For shared state, use Statewire through `appos-statewire`. The backend is a Statewire host stored in the instance's SQLite, and the app gets live state and typed commands. The Draw example (`examples/draw`) is built this way.

```js
// backend.js
import { StatewireRoom, durable } from "appos-statewire/server";
const BoardHost = resource((restored) => {
  const [state] = useStatewireState(() => restored ?? { strokes: [] });
  const commands = useStatewireCommands({
    add(stroke) { state.strokes.push({ ...stroke, by: this.caller.auth.user }); },
  });
  return durable(state, commands);
});
export class Board extends StatewireRoom((restored) => BoardHost(restored)) {}

// the app
import { cloudTransport } from "appos-statewire/client";
const { state, commands } = useStatewire({ transport: cloudTransport(room) });
```

## Versions

- Each instance runs one build. The first build to open it starts it. Older or equal builds of the app connect to it as they are.
- When a newer build connects, the instance upgrades by itself if the publisher's stable feed lists that build ([Updates](03-updates.md), or an `AppOSUpdates` service in the DID document). Beta and other channels don't move shared rooms: a room's owner approves those. Your own instance takes your newer build.
- An upgrade must be signed by a key the instance already trusts, and must be a higher build. Then `onUpgrade(from, to)` runs once.
- In the app, `appos.onUpgrade(from, to)` runs once on the first launch after an update. Use it to migrate local data (versioned IndexedDB, or a schema key in localStorage).

## Limits

1 MB requests, 5 s of CPU per call, 64 MB per instance, 50 rooms per user per app, 100 members per room. Not yet: a host that runs actors on this device ([Web actors](08-web-actors.md#hosts)), and Web Push for notifications.
