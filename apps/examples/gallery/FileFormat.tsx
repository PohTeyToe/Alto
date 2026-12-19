// The File format chapter of Reference: the specification of the file an Alto app ships as, a Web Bundle (.wbn,
// version b2) with an integrity and a signature section. What it says is what the code does:
// workers/dashboard/src/lib/swbn/sections.ts writes and parses it, integrity.ts signs it, range.ts reads it by range,
// verify.ts checks it whole.
import { useState, type ReactNode } from "react";

export const FILE_FORMAT_HEADINGS = [
  { id: "the-envelope", title: "The envelope" },
  { id: "the-integrity-section", title: "The integrity section" },
  { id: "files-and-startup-layout", title: "Files & startup layout" },
  { id: "the-signature-section", title: "The signature section" },
  { id: "identity", title: "Identity" },
  { id: "verification-order", title: "Verification order" },
  { id: "delivery-and-authoring", title: "Delivery & authoring" },
] as const;

type BlockId = "header" | "table" | "primary" | "index" | "integrity" | "signature" | "responses" | "length";

interface BlockSpec {
  id: BlockId;
  name: string;
  size: string;
  subtitle: string;
  zone: "envelope" | "head" | "body" | "trailer";
  tone: "meta" | "hashed" | "integrity" | "sig" | "body";
  role: string;
  hashedBy: string;
  summary: string;
  wire: string;
  checks: string[];
  relations: Partial<Record<BlockId, string>>;
}

const BLOCKS: readonly BlockSpec[] = [
  {
    id: "header",
    name: "header",
    size: "15 B",
    subtitle: "magic · b2",
    zone: "envelope",
    tone: "meta",
    role: "Web Bundle b2 prefix",
    hashedBy: "unhashed (structural)",
    summary:
      "Every b2 Web Bundle starts with a fixed 15-byte CBOR prefix: a 5-item array header (0x85), the 8-byte UTF-8 magic \"🌐📦\", and the 4-byte version \"b2\\0\\0\".",
    wire: `85                          ; CBOR array(5)
48 f0 9f 8c 90 f0 9f 93 a6  ; bstr(8) "🌐📦"
44 62 32 00 00              ; bstr(4) "b2\\0\\0"`,
    checks: [
      "Exact 15-byte match before parsing anything else.",
      "Any standard Web Bundle b2 reader recognizes the file.",
    ],
    relations: { table: "followed by" },
  },
  {
    id: "table",
    name: "section-lengths",
    size: "≤ 8 KiB",
    subtitle: "names & byte lengths",
    zone: "envelope",
    tone: "meta",
    role: "Section table",
    hashedBy: "unhashed (offsets only)",
    summary:
      "A CBOR byte string holding alternating section names and byte lengths in exact file order. Rewriting this table when adding or stripping signatures never changes the build hash.",
    wire: `bstr(cbor([
  "primary",   <len>,  ; optional
  "index",     <len>,
  "integrity", <len>,
  "signature", <len>,  ; absent when unsigned
  "responses", <len>,  ; always last
]))`,
    checks: [
      "Encoded in deterministic CBOR and at most 8,192 bytes.",
      "Sections appear in fixed order with responses last; any extra section must appear in integrity.sections.",
      "A tampered length causes downstream hash verification to fail—never lets wrong bytes pass.",
    ],
    relations: {
      primary: "locates",
      index: "locates",
      integrity: "locates",
      signature: "locates",
      responses: "locates",
    },
  },
  {
    id: "primary",
    name: "primary",
    size: "optional",
    subtitle: 'start URL ("/")',
    zone: "head",
    tone: "hashed",
    role: "Head · Hashed section",
    hashedBy: "integrity.sections",
    summary:
      "Optional CBOR text string naming the app's entry URL (writers emit \"/\"). Included in the head and covered by integrity.sections[\"primary\"].",
    wire: `primary = tstr   ; e.g. "/"`,
    checks: [
      "Deterministic CBOR text string.",
      "When present, SHA-256 of its raw bytes must match integrity.sections[\"primary\"].",
    ],
    relations: { integrity: "hashed by" },
  },
  {
    id: "index",
    name: "index",
    size: "CBOR map",
    subtitle: "url → [offset, len]",
    zone: "head",
    tone: "hashed",
    role: "Head · Hashed section",
    hashedBy: "integrity.sections",
    summary:
      "Maps each file's URL to [offset, length] counted from the start of the responses section. Because offsets are relative to responses, adding or removing signatures shifts zero offsets.",
    wire: `index = {
  * tstr => [ offset: uint, length: uint ]
}
; deterministic CBOR key order = integrity.responses hash order`,
    checks: [
      "Deterministic CBOR map; every entry has non-negative integer offset and length.",
      "SHA-256 of raw section bytes must match integrity.sections[\"index\"].",
      "Entries must tile the responses section back-to-back, each once, with no gaps or overlaps.",
    ],
    relations: { integrity: "hashed by", responses: "locates files in" },
  },
  {
    id: "integrity",
    name: "integrity",
    size: "32 B / file",
    subtitle: "section & file SHA-256s",
    zone: "head",
    tone: "integrity",
    role: "Head · Build identity",
    hashedBy: "SHA-256 = build hash",
    summary:
      "Holds SHA-256 digests of every listed head section and every individual response in index order. The SHA-256 of this section's raw bytes is the build hash—the canonical 64-hex identifier of a build.",
    wire: `integrity = [
  sections:  { + tstr => bstr .size 32 }, ; "index", optional "primary"
  responses: bstr                         ; 32 B SHA-256 per index entry
]
build_hash = sha256(raw_integrity_bytes)  ; 64 lowercase hex digits`,
    checks: [
      "Deterministic CBOR; responses byte string length is exactly 32 × index.length.",
      "Every head section other than signature must be listed and match its 32-byte digest.",
      "Build hash is invariant across signing, re-signing, or stripping signatures.",
    ],
    relations: {
      signature: "signed by",
      primary: "hashes",
      index: "hashes",
      responses: "hashes each file in",
    },
  },
  {
    id: "signature",
    name: "signature",
    size: "1–8 sigs",
    subtitle: "[multikey, ed25519]",
    zone: "head",
    tone: "sig",
    role: "Head · Publisher proof",
    hashedBy: "unhashed (signs integrity)",
    summary:
      "Absent in unsigned bundles. Holds 1 to 8 [multikey, sig] pairs signing a domain-separation line plus the 32-byte build hash. Verified against keys currently listed by the manifest's alto.did.",
    wire: `signature = [ + [ key: tstr, sig: bstr ] ]  ; 1..8 entries

; Ed25519 signature payload:
payload = "appos-bundle-integrity\\n" || build_hash
; (readers also accept "alto-bundle-integrity\\n")`,
    checks: [
      "Every signature of a supported key type (Ed25519 z6Mk…) must verify; a single bad signature rejects the bundle.",
      "Unknown key types are skipped and do not count as signers.",
      "At least one verified signer key must currently appear in the DID document for alto.did.",
    ],
    relations: { integrity: "signs build hash of" },
  },
  {
    id: "responses",
    name: "responses",
    size: "streamed / ranged",
    subtitle: "startup files first → rest",
    zone: "body",
    tone: "body",
    role: "Body · Per-file verified",
    hashedBy: "integrity.responses[i]",
    summary:
      "Back-to-back CBOR [headers, body] exchanges. As a writer optimization, packers place /, manifest.webmanifest, and startup JS/CSS at the front so a cold open navigates as soon as the head and manifest verify while the Service Worker streams the full compressed bundle to EOF in the background.",
    wire: `responses = [ * response ]
response  = [
  headers: bstr,  ; CBOR map { bstr => bstr }, includes ":status"
  body:    bstr   ; raw file bytes
]
; Recommended writer order: /index.html → manifest → startup assets → rest`,
    checks: [
      "Each response's exact raw bytes are hashed with SHA-256 and checked against integrity.responses[i] before a single byte is served.",
      "File headers (Content-Type, CSP, etc.) come strictly from the signed response, never the hosting server.",
      "Mismatch aborts the read with no fallback to unchecked bytes.",
    ],
    relations: { index: "located by", integrity: "verified by" },
  },
  {
    id: "length",
    name: "length",
    size: "8 B",
    subtitle: "total file size (BE)",
    zone: "trailer",
    tone: "meta",
    role: "Web Bundle trailer",
    hashedBy: "unhashed (framing)",
    summary:
      "Final 8-byte big-endian unsigned integer giving the total byte length of the .wbn file, per the Web Bundle b2 specification.",
    wire: `48 <uint64-be>   ; CBOR bstr(8), total bundle byte length`,
    checks: [
      "When reading a whole bundle, the trailer must equal bytes.length.",
      "Rewritten automatically when signatures are added or removed.",
    ],
    relations: { table: "frames" },
  },
];

const BY_ID = new Map(BLOCKS.map((b) => [b.id, b] as const));

const SAMPLE_RESPONSES = [
  { path: "/", tag: "startup", note: "HTML + manifest link" },
  { path: "/manifest.webmanifest", tag: "startup", note: "alto.did & permissions" },
  { path: "/assets/app.js", tag: "startup", note: "bundled entry" },
  { path: "/assets/lazy.wasm", tag: "range", note: "streamed in background" },
] as const;

export function FileFormatSection() {
  return (
    <section className="ref-chapter">
      <h2 id="file-format">File Format (.wbn)</h2>
      <p>
        An Alto app is one file: a{" "}
        <a href="https://wpack-wg.github.io/bundled-responses/draft-ietf-wpack-bundled-responses.html">Web Bundle</a>{" "}
        (<code>.wbn</code>, version <code>b2</code>) with two extra sections, <code>integrity</code> and{" "}
        <code>signature</code>. Standard Web Bundle readers open it and skip both. The <code>integrity</code> section
        hashes every file independently, and <code>signature</code> signs <code>integrity</code>'s own hash. Once a
        reader holds the head and verifies the signature, it trusts no host for the remaining bytes: every file read
        later is checked against its SHA-256 before use.
      </p>
      <p>
        "Must" is normative: a writer that breaks a rule writes no Alto bundle, and a reader refuses one that breaks a
        rule.
      </p>

      <BundleExplorer />
      <TrustChain />

      <h3 id="the-envelope">The envelope</h3>
      <p>
        A <code>b2</code> Web Bundle is one CBOR array of five items: magic <code>"🌐📦"</code> (8 bytes), version{" "}
        <code>"b2\0\0"</code> (4 bytes), section table (names and byte lengths), the sections themselves, and total
        file length (8-byte big-endian trailer). An Alto bundle's sections appear in fixed order:
      </p>
      <Table
        head={["Section", "Holds", "Hashed by"]}
        rows={[
          ["primary", <>The URL the app opens on (CBOR text string). Optional; writers use <code>/</code>.</>, "integrity"],
          ["index", <>Map of each file's URL to <code>[offset, length]</code> from the start of <code>responses</code>.</>, "integrity"],
          ["integrity", "Section SHA-256 map and concatenated 32-byte response SHA-256 digests.", "its own SHA-256 (build hash)"],
          ["signature", "1–8 publisher signature pairs. Absent when unsigned.", "nothing (signs integrity)"],
          ["responses", <>CBOR array of <code>[headers, body]</code> responses, back to back.</>, "integrity, file by file"],
        ]}
      />
      <p>
        The <strong>head</strong> is everything before <code>responses</code>. Because index offsets count from the
        start of <code>responses</code>, adding or stripping a signature shifts no offsets. Any unknown head section
        must be listed in <code>integrity.sections</code> or the bundle is refused: the only unhashed framing bytes
        (section table, signature, and total length) can only make a hash fail, never let forged bytes pass.
      </p>

      <h3 id="the-integrity-section">The integrity section</h3>
      <Code>{`integrity = [
  sections:  { + tstr => bstr .size 32 }, ; SHA-256 of "index" (and "primary")
  responses: bstr                         ; 32 B SHA-256 per index entry, in order
]`}</Code>
      <p>
        Each response digest covers the exact raw bytes the index points to (<code>[headers, body]</code>). Index order
        is deterministic CBOR key order. The <dfn>build hash</dfn> is the SHA-256 of the raw <code>integrity</code>{" "}
        section bytes, written as 64 lowercase hex digits. It identifies one build uniquely and stays unchanged when
        signatures are added—feeds, Alto Cloud, and share links all refer to builds by this hash.
      </p>
      <p>
        Every decoded section (<code>primary</code>, <code>index</code>, <code>integrity</code>,{" "}
        <code>signature</code>) must be{" "}
        <a href="https://www.rfc-editor.org/rfc/rfc8949#section-4.2.1">deterministic CBOR</a>: readers refuse bytes
        that do not round-trip identically, ensuring the hashed bytes are the exact bytes decoded.
      </p>

      <h3 id="files-and-startup-layout">Files &amp; startup layout</h3>
      <p>
        A response is <code>[headers, body]</code>: a byte string holding a CBOR map of header names to values (both
        byte strings, including <code>:status</code>), followed by the body byte string. Response headers come solely
        from the bundle, never from the HTTP host serving it. <code>/</code> aliases <code>/index.html</code>, and
        paths under <code>/__alto/</code> are reserved for the sandbox.
      </p>
      <p>
        Each file is hashed whole regardless of size; readers fetch large files once, verify the digest, and then serve
        byte ranges locally (e.g., Code's disk image read 1 MiB at a time). As a layout optimization, writers place the
        primary document, manifest, and startup assets first so cold opens paint as soon as those bytes arrive on the
        compressed stream.
      </p>

      <h3 id="the-signature-section">The signature section</h3>
      <Code>{`signature = [ + [ key: tstr, sig: bstr ] ] ; 1 to 8 pairs`}</Code>
      <p>
        <code>key</code> is a multikey (<code>z6Mk…</code> for Ed25519, the key type Alto verifies). <code>sig</code>{" "}
        signs the line <code>appos-bundle-integrity\n</code> (readers also accept{" "}
        <code>alto-bundle-integrity\n</code>) followed by the 32-byte build hash. Readers must verify every signature
        whose key type they support and reject the bundle if any fails; unknown key types are skipped and do not count.
        A signature counts only if the app's DID document currently lists that key.
      </p>

      <h3 id="identity">Identity</h3>
      <p>
        The app's DID is <code>alto.did</code> in the manifest linked by its primary document (
        <code>&lt;link rel="manifest"&gt;</code>). The DID determines the app's sandbox origin; see{" "}
        <a href="#/reference/origins">Web Sandbox: Origins</a> for how origins are derived and checked.
      </p>
      <p>
        Signing a bundle without a DID writes <code>alto.did</code> into its manifest (creating one from{" "}
        <code>&lt;title&gt;</code> if absent). Signing a bundle whose manifest names a different DID is refused.
      </p>

      <h3 id="verification-order">Verification order</h3>
      <p>Before storing or serving a single byte, a reader verifies in order:</p>
      <ol>
        <li>Envelope prefix and section table: fixed section order, <code>responses</code> last.</li>
        <li>Deterministic CBOR decoding and SHA-256 match for every listed head section.</li>
        <li>Every supported signature over the build hash.</li>
        <li>Identity: manifest <code>alto.did</code>, active keys in its DID document, and origin binding.</li>
        <li>Release floor: build is not older than a build that already ran on this origin.</li>
      </ol>
      <p>
        Whole-bundle loads additionally verify every response digest and the 8-byte length trailer up front. Range loads
        verify each response as it is fetched and never fall back to unchecked bytes.
      </p>

      <h3 id="delivery-and-authoring">Delivery &amp; authoring</h3>
      <p>
        A <code>.wbn</code> works offline as a single file or online from any host supporting HTTP Range requests and{" "}
        <code>Access-Control-Allow-Origin: *</code>. Cold opens verify the head and manifest, navigate immediately, and
        let the Service Worker stream one compressed <code>GET</code> to EOF in the background—serving requested files
        as bytes arrive and caching the full bundle for offline use; warm opens and updates re-read only the head and
        missing files. Hosts without Range support fall back to a single whole download.
      </p>
      <p>
        <code>alto pack</code> writes an unsigned bundle, <code>alto sign</code> signs it locally, and Mint signs with
        a managed key—adding or replacing signatures rewrites only the head and 8-byte length trailer.
      </p>
    </section>
  );
}

/** Interactive .wbn byte-stream explorer: click any block to inspect its schema, verification checks, and trust links. */
function BundleExplorer() {
  const [selected, setSelected] = useState<BlockId>("integrity");
  const active = BY_ID.get(selected)!;
  const relLabel = (id: BlockId) => active.relations[id];

  const renderTile = (id: BlockId, grow = 1) => {
    const b = BY_ID.get(id)!;
    const rel = relLabel(id);
    const isSelected = id === selected;
    return (
      <button
        key={id}
        type="button"
        className={`wbn-tile tone-${b.tone}`}
        data-selected={isSelected || undefined}
        data-related={rel ? "true" : undefined}
        style={{ flexGrow: grow }}
        onClick={() => setSelected(id)}
        aria-pressed={isSelected}
      >
        <span className="wbn-tile-top">
          <span className="wbn-tile-name">{b.name}</span>
          <span className="wbn-tile-size">{b.size}</span>
        </span>
        <span className="wbn-tile-sub">{b.subtitle}</span>
        {rel && <span className="wbn-rel">{rel}</span>}
      </button>
    );
  };

  return (
    <figure className="wbn-explorer" aria-label="Interactive byte layout of a signed Alto .wbn bundle">
      <div className="wbn-explorer-head">
        <span className="wbn-explorer-title">Binary layout · .wbn (b2)</span>
        <span className="wbn-explorer-hint">Select any section to inspect its wire encoding &amp; verification links</span>
      </div>

      <div className="wbn-bands">
        <div className="wbn-band">
          <div className="wbn-band-label">
            <span>Envelope</span>
            <small>unhashed framing</small>
          </div>
          <div className="wbn-row">
            {renderTile("header", 1.1)}
            {renderTile("table", 1.9)}
          </div>
        </div>

        <div className="wbn-band">
          <div className="wbn-band-label">
            <span>Head</span>
            <small>read first in one request · verified before any file serves</small>
          </div>
          <div className="wbn-row">
            {renderTile("primary", 0.9)}
            {renderTile("index", 1.2)}
            {renderTile("integrity", 1.5)}
            {renderTile("signature", 1.2)}
          </div>
        </div>

        <div className="wbn-band">
          <div className="wbn-band-label">
            <span>Responses &amp; Trailer</span>
            <small>index offsets start at 0 here</small>
          </div>
          <div className="wbn-row">
            <button
              type="button"
              className="wbn-tile wbn-responses-tile tone-body"
              data-selected={selected === "responses" || undefined}
              data-related={relLabel("responses") ? "true" : undefined}
              style={{ flexGrow: 4 }}
              onClick={() => setSelected("responses")}
              aria-pressed={selected === "responses"}
            >
              <span className="wbn-tile-top">
                <span className="wbn-tile-name">responses</span>
                <span className="wbn-tile-size">verified file by file</span>
              </span>
              <span className="wbn-files-strip">
                {SAMPLE_RESPONSES.map((f) => (
                  <span key={f.path} className={`wbn-file-pill kind-${f.tag}`}>
                    <code>{f.path}</code>
                  </span>
                ))}
              </span>
              {relLabel("responses") && <span className="wbn-rel">{relLabel("responses")}</span>}
            </button>
            {renderTile("length", 0.9)}
          </div>
        </div>
      </div>

      <div className="wbn-inspector" role="region" aria-live="polite" aria-label={`${active.name} section details`}>
        <div className="wbn-inspector-head">
          <div className="wbn-inspector-title">
            <code>{active.name}</code>
            <span className={`wbn-badge tone-${active.tone}`}>{active.role}</span>
          </div>
          <span className="wbn-inspector-meta">
            {active.size} · {active.hashedBy}
          </span>
        </div>

        <p className="wbn-inspector-desc">{active.summary}</p>

        <pre className="doc-code wbn-inspector-code">
          <code>{active.wire}</code>
        </pre>

        <div className="wbn-inspector-foot">
          <div className="wbn-checks">
            <div className="wbn-subhead">Reader checks</div>
            <ul>
              {active.checks.map((c, i) => (
                <li key={i}>{c}</li>
              ))}
            </ul>
          </div>
          {Object.keys(active.relations).length > 0 && (
            <div className="wbn-links">
              <div className="wbn-subhead">Connected sections</div>
              <div className="wbn-link-pills">
                {(Object.entries(active.relations) as [BlockId, string][]).map(([target, label]) => (
                  <button key={target} type="button" className="wbn-jump" onClick={() => setSelected(target)}>
                    <span className="wbn-jump-rel">{label}</span> <code>{target}</code>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </figure>
  );
}

/** Visual 4-step cryptographic chain: DID -> signature -> build hash -> files. */
function TrustChain() {
  const steps = [
    { step: "1", title: "DID document", detail: "Lists active Ed25519 multikeys (z6Mk…)", tone: "meta" },
    { step: "2", title: "signature", detail: "Signs domain line + build hash", tone: "sig" },
    { step: "3", title: "integrity", detail: "SHA-256 of section = build hash", tone: "integrity" },
    { step: "4", title: "primary · index · files", detail: "Each verified against its 32 B SHA-256", tone: "body" },
  ] as const;
  return (
    <div className="wbn-chain" aria-label="Cryptographic verification chain">
      {steps.map((s, i) => (
        <div key={s.step} className="wbn-chain-item">
          <div className={`wbn-chain-card tone-${s.tone}`}>
            <span className="wbn-chain-step">{s.step}</span>
            <div className="wbn-chain-text">
              <strong>{s.title}</strong>
              <small>{s.detail}</small>
            </div>
          </div>
          {i < steps.length - 1 && (
            <span className="wbn-chain-arrow" aria-hidden="true">
              →
            </span>
          )}
        </div>
      ))}
    </div>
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
