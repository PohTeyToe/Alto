# Boot & Lifecycle

> **Sources:** `workers/sandbox/src/boot.ts`, `workers/sandbox/src/empty.ts`, `workers/sandbox/src/inject.ts`, `workers/sandbox/src/sw.ts`, `workers/dashboard/src/lib/sandbox-frame.ts`, `packages/host/src/loader.ts`

Loading an Alto app either opens a stored build directly via `/__alto/open` or runs the boot handshake on `/__alto/boot.html`. Once the app's document loads, the frame remains hidden until first contentful paint (and any `alto.delayShow()` holds release).

## Document-state gating

Because the app's own pages share the sandbox origin with `/__alto/boot.html`, the parent tracks a state machine (`DocState = "app" | "navigating" | "boot"`) and renews the browsing context (detaching and reinserting the `<iframe>`) before opening boot:

- `alto:ready` and `alto:error` are accepted only in `"navigating"` or `"boot"`. If `alto:ready` arrives before the iframe's `load` event, the parent waits for `load` before transitioning `"navigating"` → `"boot"` and sending the open/load command.
- `alto:need-bundle` and `alto:loaded` are accepted only in `"boot"`.
- On `alto:loaded`, the parent transitions immediately to `"app"` and replies with `alto:loaded:reply`. From that point on, boot messages from the app document are ignored.
- `alto:empty` is accepted only in `"app"`.

## Boot handshake messages

| Message | Direction | Payload & Transferables | Description |
|---|---|---|---|
| `alto:ready` | `boot → parent` | `{ type, boot?: number }` | Announced on boot page startup (`*` target). `boot` is `BOOT_VERSION` (currently `2`; absent on older cached pages). |
| `alto:prepare` | `parent → boot` | `{ type, did: string }` | Optional hint sent while the parent is still streaming the bundle. Starts prefetching `did`'s DID document (cached up to 5 s) without registering the Service Worker. |
| `alto:open` | `parent → boot` | `{ type, hash: string, bundleHash?: string, trust?: Trust, recheck?: boolean, path?: string }` | Asks boot to open a previously stored bundle identified by `hash` and pinned to `bundleHash`. Re-verifies stored signatures, `trust`, and downgrade floor (`ran`). Replies `alto:loaded` or `alto:need-bundle`. |
| `alto:need-bundle` | `boot → parent` | `{ type }` | Stored copy is missing, mismatched, or failed cached verification. Parent responds with `alto:load` (signed) or `alto:load-url` (unsigned). |
| `alto:load` | `parent → boot` | `{ type, bundle: ArrayBuffer, trust?: Trust, path?: string }` (`[bundle]`) | Sends a complete signed `.wbn` bundle. Boot verifies integrity, signatures, DID keys, origin label, and build floor, stores the bundle, and replies `alto:loaded`. |
| `alto:load-url` | `parent → boot` | `{ type, bundle: ArrayBuffer, url: string, path?: string }` (`[bundle]`) | Sends an unsigned `.wbn` bundle. `url` must be on the parent's own origin (`https:` or local `http:`) and match this origin's label. Stores and replies `alto:loaded`. |
| `alto:load-range` | `parent → boot` | `{ type, url: string, did?: string, hash?: string, seed?: { start: number, bytes: ArrayBuffer }[], trust?: Trust, recheck?: boolean, path?: string }` (`seed` buffers) | Loads a signed `.wbn` by HTTP Range reads from `url`. `hash` pins the build hash; `seed` transfers bytes already streamed by the parent (still verified). Falls back to the stored verified copy if offline. |
| `alto:remote` | `parent → boot` | `{ type, url: string, start?: string, path?: string }` | Configures an app served live from a remote URL (no salt; origin label must equal `labelIn(url, parent)`). Replies `alto:loaded` with `hash` / `bundleHash` set to `"remote:<url>"`. |
| `alto:loaded` | `boot → parent` | `{ type, hash: string, primaryPath: string, bundleHash?: string, identity?: object, version?: string, build?: number, trust?: Trust }` | Verification succeeded and the Service Worker is ready. Boot waits for `alto:loaded:reply` (up to `1000 ms`), runs any pending origin move, primes startup scripts, marks `window.name`, and calls `location.replace(...)`. |
| `alto:loaded:reply` | `parent → boot` | `{ type }` | Confirms the parent received `alto:loaded` so boot can navigate immediately without losing the message source. |
| `alto:error` | `boot → parent` | `{ type, message: string, code?: string }` | Fatal boot failure. Notable codes: `"refused-parent"`, `"wrong-origin"`, `"not-yours"`, `"mismatch"`, `"publisher-unavailable"`, `"carry-refused"`, `"carry-failed"`. An `alto:load-range` error with no `code` lets `@alto-os/host` fall back to fetching the bundle whole. |

### Trust & anti-rollback rules

- Parents store `trust` (`Trust`: last verified `identity` and `highest` release) in their own storage (`TrustStore`), never trusting `trust` returned by the boot page without confirming new keys against the DID (`confirmTrust`).
- Sending `recheck: true` forces a live publisher DID lookup even if cached `verifiedAt` is fresh (used when background `watchKeys` detects revocation).
- The build floor (`ran`) lives in the sandbox origin's own IndexedDB so a parent cannot roll an app back to an older build without erasing the copy.

## Direct quick-open & fallback

When the parent already knows the verified `bundleHash`, `primaryPath`, and `keys`, it skips `/__alto/boot.html` and navigates directly to:

```text
<origin>/__alto/open?bundle=<bundleHash>&path=<path>&key=<multikey>...
```

| Message | Direction | Payload | Description |
|---|---|---|---|
| `alto:empty` | `frame → parent` | `{ type }` | Posted (to `*`) when `/__alto/open` finds no matching stored build, when the fallback empty page (`empty.ts`) loads, or when the injected agent cannot verify its parent (e.g., Firefox lacks `location.ancestorOrigins`). Parent clears cached `primaryPath` and falls back to `/__alto/boot.html`. |

## Reveal, paint holds & runtime lifecycle

| Message | Direction | Payload | Description |
|---|---|---|---|
| `alto:painted` | `agent → parent` | `{ type }` | Posted once after `DOMContentLoaded` and first contentful paint (via `PerformanceObserver` for `"paint"`, or WebKit visibility fallback). Parent reveals the frame once all holds are released (with a `1500 ms` fallback after `load`). |
| `alto:hold` | `app → parent` | `{ type, hold: string }` | Registers a named reveal hold (from `alto.delayShow()`) before the frame is shown. Capped at `5000 ms` after `load`. |
| `alto:release` | `app → parent` | `{ type, hold: string }` | Releases a previously registered reveal hold. When the last hold clears and the page has painted, the parent reveals the frame. |
| `alto:gone` | `sw → agent → parent` | `{ type }` | Service Worker detected that a range-loaded build's file is gone (404/410) from its host; relayed by the injected agent so the shell can update the app to its newest build. |
| `alto:restart` | `app → parent` | `{ type, id: string }` | Requests the parent to reboot the frame at its current path (e.g., after a `clipboard` or `local-network` permission change updates `iframe.allow`). On success the frame unloads with no reply; frames that cannot restart reply `alto:restart:reply` with `error: "unavailable"`. |
