// The File format page: the specification of the file an Alto app ships as, a Web Bundle (.wbn, version b2) with an
// integrity and a signature section. What it says is what the code does: workers/dashboard/src/lib/swbn/sections.ts
// writes and parses it, integrity.ts signs it, range.ts reads it by range, verify.ts checks it whole.
import type { ReactNode } from "react";

/** The route (#/file-format) and its title, the last of the Docs pages (gallery/Docs.tsx). */
export const FILE_FORMAT = { slug: "file-format", title: "File format" } as const;

export default function FileFormat() {
  return (
    <article className="doc">
      <h1>{FILE_FORMAT.title}</h1>
      <p>
        An Alto app is one file: a <a href="https://wpack-wg.github.io/bundled-responses/draft-ietf-wpack-bundled-responses.html">Web Bundle</a>{" "}
        (<code>.wbn</code>, version b2) with two more sections, <code>integrity</code> and <code>signature</code>.
        Every Web Bundle reader opens it, and skips the two. The integrity section hashes every file, so each file
        checks on its own; the signature section signs that one section. A reader that holds the head (everything
        before the files) and a valid signature trusts no host for the rest: every file it reads later is checked
        against its hash before a byte of it is used.
      </p>
      <p>"Must" is normative: a writer that breaks a rule writes no Alto bundle, and a reader refuses one that breaks a rule.</p>

      <Layout />

      <h2>The envelope</h2>
      <p>
        A b2 Web Bundle is one CBOR array of five items: the magic <code>"🌐📦"</code> (8 bytes), the version{" "}
        <code>"b2\0\0"</code>, the section table (a byte string holding a CBOR array of names and lengths, in the
        order the sections come), the sections, and the file's total length (8 bytes, big-endian). An Alto bundle's
        sections come in this order:
      </p>
      <Table
        head={["Section", "Holds", "Hashed by"]}
        rows={[
          ["primary", <>The URL the app opens on (a text string). Optional; writers use <code>/</code>.</>, "integrity"],
          ["index", <>A map of each file's URL to <code>[offset, length]</code> of its response, from the start of the responses section.</>, "integrity"],
          ["integrity", "The hashes below.", "its own SHA-256: the build hash"],
          ["signature", "The signatures below. Absent when unsigned.", "nothing: it signs"],
          ["responses", <>The count of files, then each response, <code>[headers, body]</code>, back to back.</>, "integrity, file by file"],
        ]}
      />
      <p>
        The head is everything before the responses section. Index offsets count from that section's start, so adding
        a signature moves no offset. Any other section must be listed in <code>integrity</code>, or the bundle is
        refused: no byte of the head is outside what is hashed but the section table, the signature section and the
        total length, which only say where things are. A wrong one makes a hash fail; it never makes wrong bytes pass.
      </p>

      <h2>The integrity section</h2>
      <Code>{`integrity = [
  sections:  { + tstr => bstr .size 32 },  ; SHA-256 of each listed section: "index", and "primary" if there is one
  responses: bstr                          ; SHA-256 of each response, 32 bytes per index entry, in index order
]`}</Code>
      <p>
        Each response hash covers the exact bytes the index points at: the response's headers and its body. Index
        order is deterministic CBOR's, keys sorted by their encoding. The <dfn>build hash</dfn> is the SHA-256 of the
        integrity section's bytes, written as 64 lowercase hex digits. It names one build exactly, and doesn't change
        when a signature is added: it is what feeds, the cloud and share links call a build.
      </p>
      <p>
        Every section a reader decodes (primary, index, integrity, signature) must be{" "}
        <a href="https://www.rfc-editor.org/rfc/rfc8949#section-4.2.1">deterministic CBOR</a>: a reader refuses one
        whose bytes aren't exactly the encoding of what it decodes to, so the bytes hashed are the bytes read. The
        responses section must be exactly the index's responses, back to back, each once.
      </p>

      <h2>Files</h2>
      <p>
        A response is <code>[headers, body]</code>: a byte string holding a CBOR map of header names to values (both
        byte strings, <code>:status</code> among them), then the body as a byte string. A file's headers come only
        from its response, never from the host that sent the bytes. <code>/</code> is <code>/index.html</code>'s copy,
        and paths under <code>/__appos/</code> are Alto's own.
      </p>
      <p>
        A file of any size is hashed whole, as one. A reader downloads a big file whole, once, checks it, and then
        answers reads of any part of it from there (the Code app's disk image, read 1 MiB at a time, works this way).
      </p>
      <p>
        Writers put the primary page and the manifest first, so the first read holds them with the head, and a Vite
        build's startup files next, followed by an empty <code>/__appos/startup</code> that marks where they end: a
        reader fetches what comes before it at once.
      </p>

      <h2>The signature section</h2>
      <Code>{`signature = [ + [ key: tstr, sig: bstr ] ]   ; 1 to 8`}</Code>
      <p>
        <code>key</code> is a multikey: <code>z6Mk…</code> for Ed25519, the only kind Alto checks. <code>sig</code>{" "}
        signs the line <code>appos-bundle-integrity</code> and a newline, then the build hash's 32 bytes. A reader must
        verify every signature of a kind it knows, and refuse the bundle if one fails; a key of a kind it doesn't know
        is skipped and doesn't count as a signer. A signature counts only if the app's DID lists its key now.
      </p>

      <h2>Identity</h2>
      <p>
        The app's DID is its manifest's <code>alto.did</code>, and the manifest is the one its primary page links (
        <code>&lt;link rel="manifest"&gt;</code>). The DID decides the origin the app runs on, so it decides whose data
        the app sees: see <a href="#/signing">Signing and identity</a> for the DIDs Alto takes, the keys each
        allows, and the checks the app's origin runs.
      </p>
      <p>
        Signing a bundle whose manifest names no DID writes it in; one with no manifest gets one, named for its page's{" "}
        <code>&lt;title&gt;</code> and linked from its primary page. A manifest that names another DID is refused.
      </p>

      <h2>Verifying</h2>
      <p>A reader checks, in order, before it stores or serves a byte:</p>
      <ol>
        <li>The envelope and the section table: the sections above, in that order, the responses last.</li>
        <li>Each listed section against its hash, and every section deterministic.</li>
        <li>Every signature, over the build hash.</li>
        <li>The identity: the manifest's DID, its keys now, and the origin.</li>
        <li>The build: not older than one that ran on that origin.</li>
      </ol>
      <p>
        Holding the whole file, it also checks every response against its hash, and that the file ends with its
        length. Reading by range, it checks each response as it reads it; a mismatch fails that read, and never falls
        back to the unchecked bytes.
      </p>

      <h2>Delivery</h2>
      <p>
        Whole, the file goes anywhere a file goes: dropped on Alto, attached to an email, on a USB stick. On a host
        that answers HTTP Range requests and allows cross-origin reads (<code>Access-Control-Allow-Origin: *</code>),
        Alto reads it in place: a cold open streams one GET from the start, the head and the files after it, and
        reads by range what it skips; a warm one reads the head again and only the files its device lacks. A host
        that ignores Range is read whole once.
      </p>

      <h2>Writing one</h2>
      <ol>
        <li>List the built files, each with its content type (from its extension).</li>
        <li>Lay them out: the primary page and the manifest first, then the startup files and the rest.</li>
        <li>Write each response, hash it, and write the index, the primary URL and the integrity section.</li>
        <li>Sign the build hash with each key, and write the signature section before the responses.</li>
      </ol>
      <p>
        <code>appos pack</code> writes an unsigned bundle and <code>appos sign</code> a signed one; Mint signs one with
        a key it holds for the app. Adding or removing a signature rewrites the head only.
      </p>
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

function Table({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="doc-table">
      <table>
        <thead>
          <tr>
            {head.map((h, i) => (
              <th key={i}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {row.map((cell, j) => (
                <td key={j}>{typeof cell === "string" && j === 0 ? <code>{cell}</code> : cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The bytes of an Alto bundle, start to end: the head (its sections), then the responses. */
function Layout() {
  const cell = (label: ReactNode, note: string, kind: string, grow = 1) => (
    <div className={`byte ${kind}`} style={{ flexGrow: grow }}>
      <span>{label}</span>
      <small>{note}</small>
    </div>
  );
  return (
    <figure className="bytes" aria-label="The byte layout of an Alto bundle">
      <div className="bytes-group">
        <div className="bytes-head">
          <span>Head</span>
          <small>read first, usually in one read</small>
        </div>
        <div className="bytes-row">
          {cell("🌐📦 b2", "magic, version", "head")}
          {cell("names, lengths", "section table", "head", 2)}
          {cell("/", "primary", "head")}
          {cell("url → [offset, length]", "index", "head", 3)}
          {cell("section hashes · file hashes", "integrity (its hash: the build hash)", "head", 4)}
          {cell("[key, sig] …", "signature", "sig", 2)}
        </div>
      </div>
      <div className="bytes-group">
        <div className="bytes-head">
          <span>Responses</span>
          <small>index offsets count from here</small>
        </div>
        <div className="bytes-row">
          {cell("/index.html", "[headers, body]", "body", 2)}
          {cell("/manifest.webmanifest", "[headers, body]", "body", 2)}
          {cell("/assets/app.js", "checked whole, against its hash", "body", 5)}
          {cell("…", "", "body")}
          {cell("length", "8 bytes", "head")}
        </div>
      </div>
      <figcaption>
        An Alto bundle, start to end: a <code>.wbn</code> any Web Bundle reader opens.
      </figcaption>
    </figure>
  );
}
