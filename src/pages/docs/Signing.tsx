import { Link } from "react-router";
import { PRODUCT_NAME } from "../../name";

const DID_JSON = `{
  "@context": ["https://www.w3.org/ns/did/v1", "https://w3id.org/security/multikey/v1"],
  "id": "did:web:simonfarshid.com:apps:todo",
  "verificationMethod": [{
    "id": "did:web:simonfarshid.com:apps:todo#appos",
    "type": "Multikey",
    "controller": "did:web:simonfarshid.com:apps:todo",
    "publicKeyMultibase": "z6Mk…"
  }],
  "assertionMethod": ["did:web:simonfarshid.com:apps:todo#appos"]
}`;

const MANIFEST = `{
  "name": "Todo",
  "version": "1.4.0",
  "appos": { "did": "did:web:simonfarshid.com:apps:todo" }
}`;

export function Signing() {
  return (
    <>
      <h1>Signing and identity</h1>
      <p>
        Every {PRODUCT_NAME} app is signed, and every app is its own DID. The DID decides the
        origin the app runs on, so it decides whose data the app can see. Only keys the DID
        lists can put code on that origin.
      </p>

      <h2>Signed bundles</h2>
      <p>
        An app file is a Signed Web Bundle (<code>.swbn</code>): an integrity block in front of
        a <code>.wbn</code>, as in the{" "}
        <a href="https://github.com/WICG/webpackage/blob/main/explainers/integrity-signature.md">
          integrity signature explainer
        </a>
        , in the form Chrome and wbn-sign write.
      </p>
      <ul>
        <li>
          Magic <code>F0 9F 96 8B F0 9F 93 A6</code>, version <code>32 62 00 00</code>{" "}
          (<code>2b\0\0</code>). Other versions are refused.
        </li>
        <li>
          Attributes: <code>{`{"webBundleId": "<the app's DID>"}`}</code>.
        </li>
        <li>
          Each signature has exactly one attribute: <code>ed25519PublicKey</code> (32 bytes) or{" "}
          <code>ecdsaP256SHA256PublicKey</code> (33 bytes). Anything else is refused, and every
          signature must be valid.
        </li>
        <li>
          Each signature covers the SHA-512 of the <code>.wbn</code>, the integrity block with
          an empty signature list, and its own attributes, each prefixed with a 64-bit
          big-endian length.
        </li>
      </ul>
      <p>
        A signature only counts if its key is one the DID lists. A key that merely sits in
        the bundle proves nothing.
      </p>

      <h2>DIDs</h2>
      <dl className="tool-list">
        <div>
          <dt>
            <code>did:key:z6Mk…</code>
          </dt>
          <dd>
            An Ed25519 key. Only that key can sign the app. Needs no network. Apps you make
            here, push from a folder or install unsigned are <code>did:key</code> apps.
          </dd>
        </div>
        <div>
          <dt>
            <code>did:web:&lt;host&gt;[:path…]</code>
          </dt>
          <dd>
            Keys come from <code>https://&lt;host&gt;/.well-known/did.json</code>, or{" "}
            <code>https://&lt;host&gt;/&lt;path…&gt;/did.json</code> with a path. HTTPS on port
            443 only, no redirects, served as JSON, 64 KB at most, 5 seconds.
          </dd>
        </div>
        <div>
          <dt>
            <code>did:plc:…</code>
          </dt>
          <dd>
            Keys come from <code>https://plc.directory/&lt;did&gt;</code>. The usual atproto
            key is secp256k1, which bundles can't be signed with, so add an Ed25519 or P-256
            key for {PRODUCT_NAME}.
          </dd>
        </div>
      </dl>
      <p>
        Only canonical DIDs are accepted, checked before anything is hashed: a lowercase public
        host, no port, no <code>localhost</code>, <code>.local</code> or other special-use
        names, no IP addresses, <code>%XX</code> escapes in uppercase and only where needed,
        no query or fragment.
      </p>
      <p>
        The keys allowed to sign are the Ed25519 and P-256 keys in the document's{" "}
        <code>assertionMethod</code>. Each entry is either embedded or a{" "}
        <code>&lt;did&gt;#fragment</code> that points into the same document's{" "}
        <code>verificationMethod</code>. Its <code>controller</code> must be the DID, and the
        document's <code>id</code> must be the DID exactly. Keys are written as{" "}
        <code>Multikey</code> with <code>publicKeyMultibase</code>, or as{" "}
        <code>publicKeyJwk</code>. Nothing is fetched to look up a key.
      </p>

      <h2>Origins</h2>
      <p>Each DID gets its own origin. The label is the hash of the DID:</p>
      <pre>
        <code>{`label  = base32(SHA-256(UTF-8 DID))   lowercase, no padding, 52 characters
origin = https://<label>.apps.auiusercontent.com`}</code>
      </pre>
      <p>
        The rule is the same for every DID method and uses all 256 bits. Labels that don't
        belong to an app always contain a hyphen, so they can never match one.{" "}
        <code>appos origin &lt;did&gt;</code> prints the origin. App info shows the DID; hover
        it to see the origin.
      </p>

      <h2>The manifest</h2>
      <pre>
        <code>{MANIFEST}</code>
      </pre>
      <ul>
        <li>
          <code>appos.did</code> is optional. When it is there, it must equal the bundle's{" "}
          <code>webBundleId</code>. <code>appos sign</code> signs as this DID unless{" "}
          <code>--did</code> says otherwise, and refuses if they differ. Leave the standard{" "}
          <code>id</code> alone; it must stay a same-origin URL.
        </li>
        <li>
          <code>version</code> (one to four dot-separated numbers, as in Isolated Web Apps)
          stops rollbacks. Each origin remembers the highest version it ran and refuses older
          ones. No version counts as 0, so an app without one can always be replaced and gets
          no rollback protection.
        </li>
      </ul>

      <h2>What the sandbox checks</h2>
      <p>
        The app's own origin checks every bundle before it stores it. {PRODUCT_NAME} only
        hands over the bytes and can't skip any of this.
      </p>
      <ol>
        <li>The file has a version 2b integrity block. Unsigned bundles are refused.</li>
        <li>Every signature matches the contents.</li>
        <li>
          If the manifest has <code>appos.did</code>, it equals the <code>webBundleId</code>.
        </li>
        <li>
          The DID is resolved again, and its keys include a key that signed the bundle. That key
          is trusted here already, or the bundle is also signed by a key that is (see below).
        </li>
        <li>The label of the DID equals this origin's label.</li>
        <li>The version is not lower than the highest one this origin ran.</li>
      </ol>
      <p>
        The signed bundle is kept under the SHA-512 of its contents and checked again, from
        storage, every time the app opens. The DID's keys are cached on its origin, so apps
        open offline. They are checked again on every update, and every 10 minutes when
        online. If the document stops listing the key, the app is removed from its origin.
      </p>

      <h2>Changing keys</h2>
      <p>
        The keys that first sign an app are pinned on its origin. A later bundle signed by a
        new key is accepted only if the DID lists that key and either:
      </p>
      <ul>
        <li>the key is already pinned, or</li>
        <li>
          the bundle is also signed by a pinned key. This is the rotation statement: sign the
          first release under the new key with the old key too (two signatures in one{" "}
          <code>.swbn</code>). The old key can already be gone from the DID document.
        </li>
      </ul>
      <p>
        Otherwise the app won't update, and says why. The user can choose "Replace and erase
        data", which deletes everything the app stored on this device and pins the new key.
        App info notes when an app's keys changed.
      </p>

      <h2>Publish an app</h2>
      <pre>
        <code>{`pnpm appos keygen todo.key --did did:web:simonfarshid.com:apps:todo
# serve the printed did.json at https://simonfarshid.com/apps/todo/did.json
pnpm appos sign examples/todo --key todo.key --did did:web:simonfarshid.com:apps:todo
# → examples/todo.swbn, ready to host or drop on ${PRODUCT_NAME}`}</code>
      </pre>
      <p>The did.json lists the public key:</p>
      <pre>
        <code>{DID_JSON}</code>
      </pre>
      <p>
        Keys are written with mode 600. <code>appos sign</code> takes a folder (built first if
        it has a build script) or a <code>.wbn</code>, and signs with wbn-sign when it is
        installed. To ship new versions to installed copies, see{" "}
        <Link to="/docs/updates">Updates</Link>.
      </p>

      <h2>Apps of your own</h2>
      <p>
        When you install an unsigned <code>.wbn</code> or make a dev app, {PRODUCT_NAME} makes
        a new Ed25519 key for that one app in the browser. Keys are never shared between apps,
        and they can't be exported. The app becomes that key's <code>did:key</code>, and every
        update is signed with the same key, so the origin and its data stay. A dev app's
        preview and its home screen copy use two keys, so they keep separate data.
      </p>
      <p>
        The key lives only in this browser's storage. Clearing site data for {PRODUCT_NAME}{" "}
        loses it, and with it the app's origin: the app can be installed again, but as a new
        app with empty data. There is no key backup yet.
      </p>
      <p>
        <code>appos push</code> does the same from the command line. It keeps one key per
        folder in <code>~/.config/appos/keys/</code>.
      </p>

      <h2>Who an app is by</h2>
      <ul>
        <li>
          <code>did:web</code>: "by simonfarshid.com ✓" once its origin verified it.
        </li>
        <li>
          <code>did:plc</code>: "by did:plc:… ✓".
        </li>
        <li>
          <code>did:key</code>, made here (a dev app or <code>appos push</code>): "Made on
          this device".
        </li>
        <li>
          <code>did:key</code>, installed from an unsigned <code>.wbn</code>: "Unsigned". It has
          no publisher signature; {PRODUCT_NAME} signed it on this device so it can run in its
          own sandbox.
        </li>
        <li>
          <code>did:key</code>, a <code>.swbn</code> signed by someone else's key: "Unverified
          publisher".
        </li>
      </ul>

      <h2>Save an app file</h2>
      <p>
        "Download", in an app's menu on the home screen or in App info, saves the exact{" "}
        <code>.swbn</code> its origin verified, as <code>&lt;name&gt;-&lt;version&gt;.swbn</code>.
        Installed somewhere else, it keeps its DID and origin. A <code>did:key</code> app shows
        there as "Unverified publisher", because only this device holds its key: updates can
        only come from here.
      </p>
    </>
  );
}
