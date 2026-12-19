## App Identity

Every signed Alto app is identified by a **Decentralized Identifier (DID)** declared in its manifest (`alto.did`). The DID—not the URL where a `.wbn` file happens to be hosted—defines who the app is, which keys are allowed to sign updates for it, and which isolated browser origin holds its data.

### Supported DID methods

Alto accepts canonical DIDs across three methods. Anything outside these canonical forms is rejected before verification or origin hashing.

| Method | Format | Key source | Typical use |
|---|---|---|---|
| **`did:key`** | `did:key:z82L…` | The DID itself (**ECDSA P-384**, multicodec `0x1201`, compressed 49-byte point, base58btc). Needs no network. Ed25519 `did:key`s (`z6Mk…`, multicodec `0xed01`) made before the switch still open; P-256 `did:key`s are rejected. | Local apps, dev builds, and anonymous or key-pinned apps. |
| **`did:web`** | `did:web:<host>[:<path>…]` | `https://<host>/.well-known/did.json` (or `/<path>/did.json`). Public hostnames only; no ports or private/local hosts. | Published apps anchored to a domain name. |
| **`did:plc`** | `did:plc:<24 base32 chars>` | `https://plc.directory/<did>` | Domain-independent apps with cryptographic key rotation via PLC. |

### Signing keys & rotation

Alto signs new bundles with **ECDSA P-384 (`ES384`, SHA-384)**. Other 256-bit NIST curves (such as P-256) and secp256k1 are rejected:

- For **`did:key`**, new keys are **P-384** (`z82L…`). Ed25519 `did:key`s (`z6Mk…`) are still accepted and verified: a `did:key` can never rotate its key, so refusing them would strand the apps already made with one and their data.
- For **`did:web`**, valid signing keys are P-384 (or legacy Ed25519) keys listed in the document's `assertionMethod` (embedded or referenced via `<did>#fragment` in the same document's `verificationMethod`), with `controller === did`.
- For **`did:plc`**, valid signing keys are the P-384 (or legacy Ed25519) `verificationMethod` entry `<did>#alto` (or legacy `<did>#appos`) with `controller === did`.

A bundle must be signed by a key the DID currently lists. When a publisher rotates keys in their `did:web` document or PLC log, subsequent builds signed by the new key update seamlessly in place while keeping the app's existing origin and storage.

Browsers fetch `did:web` and `did:plc` documents directly from the publisher (with CORS), never through an Alto proxy, so no central server sees which apps a user opens.

### Update feeds & build floor

A `did:web` or `did:plc` document can also publish a service entry with `"type": "AltoUpdates"`:

```json
{
  "type": "AltoUpdates",
  "serviceEndpoint": "https://example.com/updates.json",
  "minimumBuild": 50
}
```

- **`serviceEndpoint`:** Overrides the bundle's `alto.update` URL as the app's stable update feed.
- **`minimumBuild`:** Sets a global build floor across every device. Any copy below that build refuses to run until updated, giving publishers a way to stop a broken or compromised release.

### Unsigned & URL apps

Two non-DID app kinds are identified by their normalized URL (origin + path, no query or fragment) instead of a DID:

- **Unsigned `.wbn` embeds:** Allowed only via `@alto-os/host` when served from the embedding site's own origin (`https:`, or local `http:` on `localhost` / `127.0.0.1`).
- **URL-served (`remote`) apps:** Live web servers opened directly by URL rather than from a `.wbn` bundle.

Neither kind has a publisher signature, update feed, or salted origin.

## Origins

Alto's security model assumes every app runs under its own isolated origin derived from its DID (and the host embedding it). On the web, the sandbox maps each app onto a dedicated subdomain under a wildcard host:

```text
https://<label>.<suffix>
```

Allowed suffixes (`APP_HOST_SUFFIXES`) are `apps.auiusercontent.com` in production and `localhost` for local development. There are no trusted shells: Alto's own dashboard, any `https://` website embedding an app through `@alto-os/host`, local dev servers, and nested Alto apps all follow the exact same origin rules.

### Hostname structure

The sandbox uses three kinds of subdomains. App labels are always **52 lowercase base32 characters** (the full 256 bits of a SHA-256 digest, with no hyphens), so reserved names containing a hyphen can never collide with an app.

| Kind | Hostname | Purpose |
|---|---|---|
| **App origin** | `<52 base32 chars>.<suffix>` | One parent's isolated copy of one app. Holds the app's Service Worker, cached bundle files, and private browser storage. |
| **Keep origin** | `appos-keep.<suffix>` | Stores a backup of each parent's secret salt (`alto:keep-salt` / `alto:salt`) and serves `/__alto/warm`. Never runs apps. |
| **Companion origin** | `<52 base32 chars>-companion.<suffix>` | Untrusted extension host beside an app (such as VS Code extensions). Separate storage, read-only verified bundle, no shell access. |

### Unsalted origins

When a parent does not supply a salt—or for unsigned bundles and URL-served (`remote`) apps—the app's origin label is derived deterministically from the app's identifier (`id`, either a DID or normalized URL) and the direct parent's origin:

```text
label = base32(SHA-256(JSON.stringify([id, parentOrigin]))).slice(0, 52)
```

Because `parentOrigin` is hashed in, two different sites embedding the same app get completely separate browser storage and cookies. If an app embeds another app, the outer app's own `<label>.<suffix>` is the `parentOrigin`, so nesting folds into a fixed 52-character label at any depth.

### Salted origins

With an unsalted origin, anyone who sees the subdomain (for example, in DNS logs or browser history) can hash `[did, parentOrigin]` and tell which app is running. Alto's shell—and any `@alto-os/host` embedder that passes a `salt`—uses a **salted origin** for signed (`did:`) apps instead.

Each install generates a random 32-byte secret `salt` (43 base64url characters). To avoid ever sending that master `salt` into an app's origin, the label is computed in three steps:

```text
copyKey = base64url(HMAC-SHA-256(salt, "apps:copy-key\n" + did))
chain   = base64url(SHA-256(JSON.stringify(["apps:chain", parentOrigin, copyKey])))
label   = base32(SHA-256(JSON.stringify(["apps:chained", chain, did]))).slice(0, 52)
```

1. **Per-app `copyKey`:** The parent sends only `copyKey` (via `postMessage` on boot and erase), never the raw `salt`. Even if a compromised app reads its `copyKey`, it cannot derive the salt or any other app's origin.
2. **Two-step `chain` → `label`:** Splitting the hash lets an app prove its identity to an outside service without revealing the parent origin or the salt. The Service Worker exposes `{ did, chain }` at `/__alto/proof`; any verifier can recompute `labelInChain(did, chain)` and confirm it matches the browser's `event.origin`.
3. **Privacy, not isolation:** Salt secrecy only hides which app is on which subdomain. Actual data isolation still comes from the boot page verifying the browser-reported `event.origin` of `window.parent`.

### Backup salt origin (`appos-keep`)

Alto keeps its 32-byte salt in the dashboard's own IndexedDB, and backs up a copy on the dedicated `appos-keep.<suffix>` origin via a hidden boot iframe (`alto:keep-salt` / `alto:salt`).

If the dashboard's own storage is cleared while app origins survive, Alto recovers the same salt from `appos-keep` so existing apps reopen on the same origins with their data intact. The first salt stored for a given `parentOrigin` sticks.

The same `appos-keep` origin also serves `GET /__alto/warm` (`204 No Content`), which the shell loads ahead of time to warm the browser's cross-site subframe HTTP/2 connection pool without leaking any app's subdomain to DNS.

### Companion origins

An app that hosts untrusted third-party code (such as editor extensions) can open pages on its companion origin:

```text
https://<app-label>-companion.<suffix>
```

Because it is a different origin from `<app-label>.<suffix>`, the companion gets its own isolated browser storage and cannot touch the app's IndexedDB, cookies, or shell `postMessage` bridge. Its Service Worker serves the app's verified bundle read-only (obtained from the app via `/__alto/companion`), and pages only load when framed by the owning app with a single-use `?alto-companion=<nonce>` token.

### Parent frame policy

On boot and erase, the sandbox locks onto the browser-populated `event.origin` of the first `postMessage` from `window.parent` and checks whether that parent is allowed to frame apps:

- **Allowed:** Any `https:` origin, `http://localhost:*`, `http://127.0.0.1:*`, or another Alto app origin (`<52 base32 chars>.<suffix>`) when itself running inside a parent frame.
- **Refused:** Opaque origins (`"null"`, `file:`, `data:`, sandboxed iframes without `allow-same-origin`), non-local `http:` origins, and an Alto app origin opened top-level (`window.parent === window.top`).

Refused parents receive `alto:error` with `code: "refused-parent"` and nothing boots.
