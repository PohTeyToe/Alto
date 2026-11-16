import { Link } from "react-router";
import { PRODUCT_NAME } from "../../name";

const MANIFEST = `{
  "name": "Draw",
  "version": "1.0.0",
  "appos": {
    "did": "did:web:simonfarshid.com:apps:draw",
    "backend": { "main": "backend.js", "classes": ["Board"] },
    "network": "none"
  }
}`;

const BACKEND = `import { DurableObject } from "cloudflare:workers";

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
}`;

const CLIENT = `import { appos } from "appos-cloud";

const cloud = await appos.cloud();         // the signed-in user
const notes = cloud.instance("Notes");     // theirs alone
await notes.call("add", "milk");

const room = cloud.room("Board", "kitchen"); // shared; the first to open it owns it
const link = await cloud.shareLink(room);  // others join with it`;

const STATEWIRE = `// backend.js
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
const { state, commands } = useStatewire({ transport: cloudTransport(room) });`;

export function CloudBackends() {
  return (
    <>
      <h1>Cloud backends</h1>
      <p>
        An app can carry its own backend in its signed bundle. {PRODUCT_NAME} runs it in the
        cloud for each signed-in user, or for each shared room. Every instance has its own
        SQLite and is sandboxed: it reaches only the hosts the app declares, and other apps and
        users can't read its data. Backends need a sign-in with assistant-ui. Without one, apps
        run as before, on the device only.
      </p>

      <h2>Declare it</h2>
      <pre>
        <code>{MANIFEST}</code>
      </pre>
      <ul>
        <li>
          <code>main</code> is one bundled ES module in the bundle. It may import only{" "}
          <code>cloudflare:workers</code> and <code>node:*</code>.
        </li>
        <li>
          <code>classes</code> are the Durable Object classes it exports. Each is a kind of
          instance.
        </li>
        <li>
          <code>network</code> is <code>"none"</code> (the default) or a list of hosts the
          backend may reach over https.
        </li>
        <li>
          <code>minClient</code> (optional, in <code>backend</code>): older versions of the app
          are asked to update before they connect.
        </li>
      </ul>

      <h2>Write it</h2>
      <pre>
        <code>{BACKEND}</code>
      </pre>
      <ul>
        <li>
          <code>env.appos.identity</code> is <code>{"{ app, user }"}</code>: the app's DID and
          the user the cloud verified. Apps never handle keys or sign-in tokens.
        </li>
        <li>
          <code>env.appos.schedule(ms, data)</code> runs <code>onSchedule(data)</code> later.{" "}
          <code>env.appos.notify({"{ title }"})</code> shows a notification in the account menu.
        </li>
        <li>
          Methods are callable from the app. Names starting with <code>_</code>, and{" "}
          <code>fetch</code>, <code>onSchedule</code> and <code>onUpgrade</code>, are not.
        </li>
      </ul>

      <h2>Use it from the app</h2>
      <pre>
        <code>{CLIENT}</code>
      </pre>
      <p>
        Requests go to <code>/__appos/cloud/</code> on the app's own origin with a short-lived
        token {PRODUCT_NAME} gives the app. The token works only from that origin.
      </p>

      <h2>Share rooms</h2>
      <ul>
        <li>
          Whoever opens a room first owns it. The owner adds members by their appOS ID (in the
          account menu), or shares a link.
        </li>
        <li>
          A share link opens the app in a tab, even for people who haven't installed it. Its room
          key stays in the <code>#</code> part of the link. Install keeps the app and its data.
        </li>
        <li>
          <code>room.rotateInvite()</code> makes a new key. Older links stop working.
        </li>
      </ul>

      <h2>Sync with Statewire</h2>
      <p>
        For shared state, use Statewire through <code>appos-statewire</code>. The backend is a
        Statewire host stored in the instance's SQLite, and the app gets live state and typed
        commands. The Draw example (<code>examples/draw</code>) is built this way.
      </p>
      <pre>
        <code>{STATEWIRE}</code>
      </pre>

      <h2>Versions</h2>
      <ul>
        <li>
          Each instance runs one version. The first version to open it starts it. Older or equal
          versions of the app connect to it as they are.
        </li>
        <li>
          When a newer version connects, the instance upgrades by itself if the publisher's
          update feed lists that version (<Link to="/docs/updates">Updates</Link>, or an{" "}
          <code>AppOSUpdates</code> service in the DID document). Otherwise a room's owner
          approves it. Your own instance takes your newer version.
        </li>
        <li>
          An upgrade must be signed by a key the instance already trusts, and must be a higher
          version. Then <code>onUpgrade(from, to)</code> runs once.
        </li>
        <li>
          In the app, <code>appos.onUpgrade(from, to)</code> runs once on the first launch after
          an update. Use it to migrate local data (versioned IndexedDB, or a schema key in
          localStorage).
        </li>
      </ul>

      <h2>Limits</h2>
      <p>
        1 MB requests, 5 s of CPU per call, 64 MB per instance, 50 rooms per user per app, 100
        members per room. Not yet: a local mode that runs the backend in the browser, and Web
        Push for notifications.
      </p>
    </>
  );
}
