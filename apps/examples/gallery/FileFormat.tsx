// The File format page: how an appOS app is packed into one file, as appOS reads and writes it today (appOS's
// src/lib/swbn/: integrity.ts, range.ts, chunks.ts, identity.ts, manifest.ts; src/lib/pack.ts; sandbox/src/boot.ts).
import type { ReactNode } from "react";

/** The route (#/file-format) and the sidebar's entry. */
export const FILE_FORMAT = { slug: "file-format", title: "File format" } as const;

export default function FileFormat() {
  return (
    <article className="doc">
      <h1>{FILE_FORMAT.title}</h1>
      <p>
        An appOS app ships as one file that holds every file of its build. It comes in two forms. A <code>.wbn</code> is
        a plain Web Bundle: what <code>appos()</code>, <code>withAppOS</code> and <code>appos-pack</code> write, and
        what a site embeds and serves itself, as every example here does. A <code>.swbn</code> is the same{" "}
        <code>.wbn</code> with a signed integrity block in front, which names the app's identity and proves who made
        it: what <code>appos sign</code> writes (<code>push</code> and <code>publish</code> sign the same way), and what
        appOS signs apps made on the device into.
      </p>

      <Layout />

      <h2>The Web Bundle (.wbn)</h2>
      <p>
        A <a href="https://github.com/WICG/webpackage">Web Bundle</a>{" "}
        (version <code>b2</code>) is one CBOR array: the magic <code>🌐📦</code>, the version, the lengths of its
        sections, the sections, and the bundle's total length. Three sections matter:
      </p>
      <ul>
        <li>
          <code>index</code>: each URL, mapped to where its response sits in <code>responses</code>.
        </li>
        <li>
          <code>primary</code>: the URL the app opens on. appOS packs it as <code>/</code>.
        </li>
        <li>
          <code>responses</code>: one <code>[headers, payload]</code> per file. The headers are a CBOR map with{" "}
          <code>:status</code> and <code>content-type</code>; the payload is the file's bytes.
        </li>
      </ul>
      <p>
        appOS stores every file as it is, uncompressed, so any of them can be read from the middle, with its content
        type from its extension. <code>/index.html</code> is also served at <code>/</code> (and{" "}
        <code>/a/index.html</code> at <code>/a</code>). Paths under <code>/__appos/</code> are reserved; TypeScript
        declarations (<code>.d.ts</code>) are left out.
      </p>

      <h2>The signed bundle (.swbn)</h2>
      <p>
        A <code>.swbn</code> is an integrity block, per Chrome's{" "}
        <a href="https://github.com/WICG/webpackage/blob/main/explainers/integrity-signature.md">
          integrity-signature explainer
        </a>
        , followed by the <code>.wbn</code> byte for byte. The block is a CBOR array:
      </p>
      <Code>{`integrity-block = [
  magic:      h'F0 9F 96 8B F0 9F 93 A6',   ; "🖋📦"
  version:    h'32 62 00 00',               ; "2b\\0\\0", as Chrome and wbn-sign write
  attributes: { "webBundleId": tstr, ? "apposFiles": {…} },
  signatures: [ [ { "ed25519PublicKey": bstr .size 32 }
                / { "ecdsaP256SHA256PublicKey": bstr .size 33 }, signature: bstr ] ]
]`}</Code>
      <p>
        There are one to eight signatures, and every one must verify. Each signs three things, each prefixed with its
        length as a 64-bit big-endian integer: the SHA-512 of the <code>.wbn</code>, the integrity block with an empty
        signature list, and that signature's own attributes map. So a signature covers the files and every attribute of
        the block, <code>apposFiles</code> included. Verifying needs only WebCrypto, so the sandbox does it in the
        browser.
      </p>

      <h3>Identity and origin</h3>
      <p>
        <code>webBundleId</code> is the app's DID: a <code>did:key</code> (one Ed25519 key, the default of the CLI and
        of apps made on the device), a <code>did:web</code> (keys from the site's <code>did.json</code>) or a{" "}
        <code>did:plc</code>. The keys that may sign are those in the DID document's <code>assertionMethod</code>. If
        the manifest names a DID (<code>appos.did</code>), it must equal <code>webBundleId</code>.
      </p>
      <p>
        The DID decides where the app runs. Its origin label is the lowercase base32 of the SHA-256 of the DID, all 52
        characters, so the app runs on <code>https://&lt;label&gt;.apps.auiusercontent.com</code>, and the sandbox there
        runs only the app whose DID hashes to its own label. The first keys that sign an app are pinned on its origin;
        an update signed by other keys is refused unless a pinned key co-signs it, or the user chooses to replace the app, which erases its data. An unsigned <code>.wbn</code> has
        its URL as its identity (https, or http on localhost for development), labelled the same way from the URL, and
        must be served from the embedding site's own origin.
      </p>

      <h2>The file list (apposFiles)</h2>
      <p>
        appOS's signer adds one attribute next to <code>webBundleId</code>: a list of every file, where it sits and its
        hash.
      </p>
      <Code>{`"apposFiles": {
  "v": 1,
  "wbn": bstr,           ; SHA-512 of the .wbn: what the signatures cover
  "version": tstr,       ; the manifest's version ("0" if none)
  ? "build": uint,       ; appos.build
  "primary": tstr,       ; the path the app opens on
  "files": { path: [status, headers, offset, length, sha256, ? table] }
}
table = [offset, length, sha256]   ; files of 4 MiB or more`}</Code>
      <p>
        Offsets count from the start of the <code>.wbn</code>, the byte after the integrity block. A file's{" "}
        <code>sha256</code> covers its payload, and its headers (its content type too) come from this list, never from
        the server that sent the bytes. A file of 4 MiB or more also has a chunk table, a resource of its own in the
        bundle at <code>/__appos/chunks</code> + its path: one SHA-256 per 1 MiB chunk, back to back. Its entry's{" "}
        <code>table</code> says where that table sits and its hash. Resources under <code>/__appos/</code> are not
        listed themselves.
      </p>
      <p>
        <strong>Why.</strong> The list lets a bundle be opened from any static host that answers HTTP Range requests,
        without downloading it whole and without trusting that host. The signatures cover the integrity block, so they
        sign the list, and they cover the <code>.wbn</code>'s SHA-512, which a reader that never downloads the{" "}
        <code>.wbn</code> takes from the list instead of computing it. So one small read (the first 64 KiB, more if the
        block is bigger) proves who signed which files. Every later read is checked against its hash before a byte of
        it is used; a big file streams and seeks one checked 1 MiB chunk at a time.
      </p>
      <p>
        <strong>Compatibility.</strong> The list is one more entry in the attributes map, so the file is still a valid{" "}
        <code>.swbn</code>: readers that don't know <code>apposFiles</code> ignore it, and installing a whole bundle
        works as before. A bundle signed without the list opens whole, but not from its URL.
      </p>

      <h2>The manifest</h2>
      <p>
        appOS reads the app's web app manifest from the bundle, the one its <code>index.html</code> links with{" "}
        <code>&lt;link rel="manifest"&gt;</code>, and requires one. When the page links none, <code>appos()</code> and{" "}
        <code>withAppOS</code> link <code>public/manifest.webmanifest</code> (or <code>manifest.json</code>), or write
        one named for the page's <code>&lt;title&gt;</code> with <code>start_url</code> <code>/</code>. Besides{" "}
        <code>name</code>, <code>description</code> and <code>version</code> (what App info shows), appOS's own
        settings sit in an <code>appos</code> member, signed with the rest of the bundle:
      </p>
      <Code>{`{
  "name": "Todo",
  "version": "1.2.0",
  "appos": {
    "did": "did:web:example.com:apps:todo",
    "build": 12,
    "update": "https://example.com/apps/todo/updates.json",
    "permissions": ["local-network"]
  }
}`}</Code>
      <ul>
        <li>
          <code>did</code>: the app's identity; the bundle's <code>webBundleId</code> must equal it.
        </li>
        <li>
          <code>build</code>: a positive integer that goes up with every published build. The sandbox remembers the
          highest build each origin ran and refuses older ones. Without it, a dot-number <code>version</code> orders
          builds.
        </li>
        <li>
          <code>update</code> and <code>channels</code>: where appOS looks for newer versions.
        </li>
        <li>
          <code>permissions</code>: browser features the app's frame needs, delegated when the frame is made.
        </li>
      </ul>
      <p>
        Other members declare a backend (<code>actors</code>, <code>server</code>), what it may reach (
        <code>network</code>), the person's accounts it uses (<code>connections</code>), and more.
      </p>

      <h2>Making one</h2>
      <ul>
        <li>
          <code>appos()</code>, the Vite plugin: <code>vite build</code> writes the app to{" "}
          <code>node_modules/.appos/dist/</code> and packs it into <code>dist/app.wbn</code>.
        </li>
        <li>
          <code>withAppOS</code>, the Next.js adapter, packs <code>dist/app.wbn</code> on <code>next build</code>.
        </li>
        <li>
          <code>appos-pack &lt;dir&gt; --out app.wbn</code>, or <code>pack({"{ dir, out }"})</code> from{" "}
          <code>@assistant-ui/appos/pack</code>, packs any built folder with an <code>index.html</code> at its root.{" "}
          <code>[hash]</code> in <code>out</code> becomes the first 12 hex digits of the bundle's SHA-256.
        </li>
        <li>
          These write an unsigned <code>.wbn</code>. <code>appos sign &lt;dir|file.wbn&gt; --key &lt;keyfile&gt;</code>{" "}
          (and <code>push</code>, <code>publish</code>) signs one into a <code>.swbn</code>, with the file list.
        </li>
      </ul>

      <h2>Loading one</h2>
      <p>
        A bundle reaches the sandbox, on the app's own origin, as a message to its boot page. For a signed bundle, the
        boot page checks the signatures, the identity and the label, and that the release is no older than one that
        ran there, before it stores or serves a byte.
      </p>
      <ul>
        <li>
          <strong>Whole</strong>: <code>appos:load {"{ bundle, hash }"}</code> hands over the whole <code>.swbn</code>,
          which is stored and checked again from storage on every open; <code>appos:open {"{ hash }"}</code> opens a
          stored one. <code>appos:load-url {"{ bundle, url, hash }"}</code> does the same for an unsigned{" "}
          <code>.wbn</code> from the embedding site's own origin: what <code>&lt;AppOSApp src&gt;</code> does.
        </li>
        <li>
          <strong>By range</strong>:{" "}
          <code>appos:load-range {"{ url, hash?, path?, seed? }"}</code> opens a <code>.swbn</code> at{" "}
          <code>url</code> on any host that answers Range requests. The boot page reads and checks its head, then the
          service worker serves each file by a range read checked against the file list (a first open fetches the small
          files in a few ranges). <code>hash</code> pins the build (the SHA-512 of its <code>.wbn</code>): another is
          refused, and the one stored from that URL opens with no read at all. <code>seed</code> is the bytes appOS's
          shell already read as it added the app; reads they cover are answered from them, and checked all the same.{" "}
          <code>path</code> opens a page other than the primary one. A host without Range support is read whole once.
        </li>
      </ul>
    </article>
  );
}

function Code({ children }: { children: string }) {
  return (
    <pre className="doc-code">
      <code>{children}</code>
    </pre>
  );
}

/** The bytes of a .swbn, start to end: the integrity block, then the .wbn its offsets count from. */
function Layout() {
  const cell = (label: ReactNode, note: string, kind: string, grow = 1) => (
    <div className={`byte ${kind}`} style={{ flexGrow: grow }}>
      <span>{label}</span>
      <small>{note}</small>
    </div>
  );
  return (
    <figure className="bytes" aria-label="The byte layout of a .swbn">
      <div className="bytes-group">
        <div className="bytes-head">
          <span>Integrity block</span>
          <small>signed; read first</small>
        </div>
        <div className="bytes-row">
          {cell("🖋📦", "magic", "sig")}
          {cell("2b\\0\\0", "version", "sig")}
          {cell("webBundleId · apposFiles", "attributes", "sig", 4)}
          {cell("[key, sig] …", "signatures", "sig", 2)}
        </div>
      </div>
      <div className="bytes-group">
        <div className="bytes-head">
          <span>.wbn</span>
          <small>offsets count from here</small>
        </div>
        <div className="bytes-row">
          {cell("🌐📦", "magic", "wbn")}
          {cell("b2", "version", "wbn")}
          {cell("index · primary", "sections", "wbn", 2)}
          {cell("[headers, payload] …", "responses", "wbn", 5)}
          {cell("length", "", "wbn")}
        </div>
      </div>
      <figcaption>
        A <code>.swbn</code>, start to end. A <code>.wbn</code> is the second part alone.
      </figcaption>
    </figure>
  );
}
