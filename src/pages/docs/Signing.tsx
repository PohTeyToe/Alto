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

export function Signing() {
  return (
    <>
      <h1>Signing and identity</h1>
      <p>
        Every {PRODUCT_NAME} app is signed, and every app is its own DID. The DID decides the
        origin the app runs on, so it decides whose data the app can see. Only keys the DID
        allows can put code on that origin.
      </p>

      <h2>Signed bundles</h2>
      <p>
        An app file is a Signed Web Bundle (<code>.swbn</code>): an integrity block in front of
        a <code>.wbn</code>, as in the{" "}
        <a href="https://github.com/WICG/webpackage/blob/main/explainers/integrity-signature.md">
          integrity signature explainer
        </a>
        .
      </p>
      <ul>
        <li>
          Magic <code>F0 9F 96 8B F0 9F 93 A6</code>, version <code>32 00 00 00</code>.
          Bundles from wbn-sign and Chrome (<code>32 62 00 00</code>) are read too.
        </li>
        <li>
          Attributes: <code>{`{"webBundleId": "<the app's DID>"}`}</code>.
        </li>
        <li>
          Signatures: Ed25519 (<code>ed25519PublicKey</code>, 32 bytes) or ECDSA P-256
          (<code>ecdsaP256SHA256PublicKey</code>, 33 bytes). Every signature must be valid.
        </li>
        <li>
          Each signature covers the SHA-512 of the <code>.wbn</code>, the integrity block with
          an empty signature list, and its own attributes, each prefixed with a 64-bit
          big-endian length.
        </li>
      </ul>
      <p>
        Dropping an unsigned <code>.wbn</code> still works. {PRODUCT_NAME} signs it on this
        device first (see "Apps of your own").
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
            <code>https://&lt;host&gt;/&lt;path…&gt;/did.json</code> with a path. HTTPS only,
            no redirects to another host, 64 KB at most. <code>%3A</code> in the host is a port.
          </dd>
        </div>
        <div>
          <dt>
            <code>did:plc:…</code>
          </dt>
          <dd>
            Keys come from <code>https://plc.directory/&lt;did&gt;</code>. The usual atproto
            key is secp256k1, which bundles can't be signed with, so add an Ed25519 or P-256
            verification method for {PRODUCT_NAME}.
          </dd>
        </div>
      </dl>
      <p>
        The keys allowed to sign are the Ed25519 and P-256 verification methods the DID
        document lists now: <code>Multikey</code> with <code>publicKeyMultibase</code>, or{" "}
        <code>publicKeyJwk</code>. To rotate keys, change the document.
      </p>

      <h2>Origins</h2>
      <p>Each DID gets its own origin. The label is a hash of the DID:</p>
      <pre>
        <code>{`label  = base32(SHA-256(UTF-8 DID))[0:32]   lowercase, no padding
origin = https://<label>.apps.auiusercontent.com`}</code>
      </pre>
      <p>
        That is 160 bits, the same rule for every DID method. Labels that don't belong to an
        app always contain a hyphen, so they can never match one. <code>appos origin
        &lt;did&gt;</code> prints the origin. App info shows the DID and can copy the origin.
      </p>

      <h2>What the sandbox checks</h2>
      <p>
        The app's own origin checks the bundle before it stores it, and serves nothing it
        didn't check. {PRODUCT_NAME} only hands over the bytes and can't skip any of this.
      </p>
      <ol>
        <li>The file has an integrity block. Unsigned bundles are refused.</li>
        <li>Every signature matches the contents.</li>
        <li>
          If the manifest has <code>{`"appos": {"did": …}`}</code>, it equals the{" "}
          <code>webBundleId</code>.
        </li>
        <li>The DID's current keys include a key that signed the bundle.</li>
        <li>The label of the DID equals this origin's label.</li>
      </ol>
      <p>
        The keys a DID lists are cached on its origin, so apps open offline. They are checked
        again on every update, and every 10 minutes when online. If the document stops listing
        the key, the app is removed from its origin. The first key list is kept; if it changes
        later, App info says the keys changed.
      </p>

      <h2>Declare the DID in the manifest</h2>
      <p>
        Put the DID in a namespaced member of the web app manifest. Leave the standard{" "}
        <code>id</code> alone; it must stay a same-origin URL.
      </p>
      <pre>
        <code>{`{
  "name": "Todo",
  "appos": { "did": "did:web:simonfarshid.com:apps:todo" }
}`}</code>
      </pre>
      <p>
        <code>appos sign</code> signs as this DID unless <code>--did</code> says otherwise, and
        refuses if they differ. Without one, apps are signed as their key's{" "}
        <code>did:key</code>.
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
        it has a build script) or a <code>.wbn</code>.
      </p>

      <h2>Apps of your own</h2>
      <p>
        When you install an unsigned <code>.wbn</code> or make a dev app, {PRODUCT_NAME} makes
        an Ed25519 key for it in the browser. The key can't be exported. The app becomes that
        key's <code>did:key</code>, and every update is signed with the same key, so the
        origin and its data stay. A dev app's preview and its home screen copy use two keys,
        so they keep separate data.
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
          <code>did:key</code>: "Made on this device" if the key is here or it was pushed
          here, otherwise "Unverified publisher".
        </li>
      </ul>
    </>
  );
}
