import { Link } from "react-router";
import { PRODUCT_NAME } from "../../name";

const MANIFEST = `{
  "name": "Todo",
  "version": "1.1.0",
  "appos": {
    "did": "did:web:simonfarshid.com:apps:todo",
    "update": "https://simonfarshid.com/apps/todo/updates.json"
  }
}`;

const UPDATES_JSON = `{
  "versions": [
    { "version": "1.1.0", "src": "todo-1.1.0.swbn" },
    { "version": "1.0.0", "src": "https://cdn.example.com/todo-1.0.0.swbn" }
  ]
}`;

export function Updates() {
  return (
    <>
      <h1>Updates</h1>
      <p>
        {PRODUCT_NAME} keeps apps up to date itself. Any app can take part: it says where its
        new versions are listed, and {PRODUCT_NAME} checks there. Where a file comes from
        doesn't matter. An update is installed only if it is signed by a key the app's DID
        lists and is a higher version.
      </p>

      <h2>Say where updates are</h2>
      <p>
        Add <code>appos.update</code> to the app's web app manifest:
      </p>
      <pre>
        <code>{MANIFEST}</code>
      </pre>
      <ul>
        <li>
          The URL is inside the signed bundle, so nobody else can change it. A newer signed
          version can move it.
        </li>
        <li>
          It must be <code>https</code> on port 443, on a public host: no IP addresses,{" "}
          <code>localhost</code>, <code>.local</code> or other special-use names.
        </li>
        <li>
          <code>version</code> is required to publish: one to four numbers, like{" "}
          <code>1.1.0</code>. See{" "}
          <Link to="/docs/signing">Signing and identity</Link>.
        </li>
      </ul>

      <h2>updates.json</h2>
      <p>The update manifest lists versions, as in Chrome's Isolated Web Apps:</p>
      <pre>
        <code>{UPDATES_JSON}</code>
      </pre>
      <ul>
        <li>
          {PRODUCT_NAME} picks the highest <code>version</code> above the installed one.
          Entries with a version it can't read are skipped.
        </li>
        <li>
          <code>src</code> can be relative to the <code>updates.json</code> URL. It follows
          the same URL rules.
        </li>
        <li>
          The bundle's own manifest must have the version the entry says, and the bundle must
          be signed as the same DID.
        </li>
        <li>
          Redirects are not followed. <code>updates.json</code> can be 256 KB at most, a
          bundle 32 MB. Requests time out after 10 and 60 seconds.
        </li>
      </ul>

      <h2>Publish an update</h2>
      <pre>
        <code>{`pnpm appos publish examples/todo --key todo.key --out site/apps/todo
# → site/apps/todo/todo-1.1.0.swbn, and site/apps/todo/updates.json lists it`}</code>
      </pre>
      <p>
        <code>appos publish</code> signs the folder like <code>appos sign</code>, names the file{" "}
        <code>&lt;name&gt;-&lt;version&gt;.swbn</code>, and adds it to{" "}
        <code>updates.json</code> in the same folder, creating it if needed. It refuses to
        overwrite a version that's already there unless you pass <code>--force</code>. Upload
        the folder so <code>appos.update</code> points at its <code>updates.json</code>.
      </p>

      <h2>Trust</h2>
      <p>
        An update goes through the same checks as an install, on the app's own origin:
      </p>
      <ol>
        <li>Every signature is valid, and the bundle is signed as the app's DID.</li>
        <li>
          The DID is resolved again, and a key that signed the update is listed in it. That key
          is already trusted for this app, or the update is co-signed by one that is.
        </li>
        <li>The DID's label is this origin's label.</li>
        <li>The version is higher than the installed one, and not lower than any that ran.</li>
      </ol>
      <p>
        A bundle signed by a key the app hasn't trusted before is refused. Automatic updates
        never erase data. To move an app to new keys without a co-signature, install the new
        version by hand and choose "Replace and erase data".
      </p>
      <p>
        Fetches go through the app's sandbox origin (<code>/__appos/fetch-update</code>),
        because update hosts rarely send CORS headers. It only answers {PRODUCT_NAME}{" "}
        dashboards and only fetches public <code>https</code> URLs.
      </p>

      <h2>When it checks</h2>
      <ul>
        <li>When you open the app.</li>
        <li>Every 6 hours while {PRODUCT_NAME} is open.</li>
        <li>When you click "Check for updates" in App info.</li>
      </ul>
      <p>
        If the app is closed, the update is installed right away. If it's open, it keeps
        running, and the update applies the next time you open it. App info shows "Update
        ready" until then.
      </p>

      <h2>Settings</h2>
      <p>Each app has a setting in App info:</p>
      <dl className="tool-list">
        <div>
          <dt>Automatic</dt>
          <dd>The default. Updates install as described above.</dd>
        </div>
        <div>
          <dt>Ask first</dt>
          <dd>
            App info shows "Update available" with a button, and the icon gets a dot.
          </dd>
        </div>
        <div>
          <dt>Off</dt>
          <dd>
            {PRODUCT_NAME} never checks. "Check for updates" still works and only offers what
            it finds.
          </dd>
        </div>
      </dl>
      <p>
        If a check or an update fails, the installed version keeps running and its data stays.
        App info shows "Last check: failed" and why.
      </p>

      <h2>Apps without an update URL</h2>
      <p>
        Apps made on this device, dev apps, and apps with no <code>appos.update</code> aren't
        checked. They update when you install or push them again.
      </p>
    </>
  );
}
