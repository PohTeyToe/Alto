# Updates & Migrations

> **Sources:** `workers/sandbox/src/boot.ts`, `workers/sandbox/src/erase-page.ts`, `workers/sandbox/src/carry.ts`, `workers/sandbox/src/move.ts`, `workers/sandbox/src/companion.ts`, `workers/sandbox/src/sw.ts`, `packages/host/src/copies.ts`, `workers/dashboard/src/lib/sandbox-frame.ts`

Maintenance operations run in hidden `0×0` sandbox iframes (`hiddenBootFrame`) with the same `sandbox` and `referrerPolicy` attributes as visible app frames. Each waits for `alto:ready` (after `load`), sends one command, and resolves on its completion message or rejects on `alto:error`.

## Staging updates

Runs against `/__alto/boot.html` (never navigates and never registers the Service Worker).

| Message | Direction | Payload & Transferables | Description |
|---|---|---|---|
| `alto:stage` | `parent → boot` | `{ type, bundle: ArrayBuffer, apply: boolean, current?: { version: string, build?: number }, trust?: Trust }` (`[bundle]`) | Verifies a signed update bundle against the origin, DID keys, `current` (must be strictly newer), and the origin's build floor (`ran`). Stores the bundle only when `apply: true`. |
| `alto:staged` | `boot → parent` | `{ type, hash: string, primaryPath: string, version: string, build?: number, identity: object, applied: boolean, bundleHash: string, trust?: Trust }` | Returned once verification (and optional storage) completes. |

## Erasing an app copy

Supported by both `/__alto/boot.html` and the standalone `/__alto/erase.html` (which bypasses the Service Worker so a broken copy can still be wiped).

| Message | Direction | Payload | Description |
|---|---|---|---|
| `alto:erase` | `parent → boot / erase` | `{ type, id: string }` | Verifies that this origin is the parent's copy of `id` (else `alto:error` with `code: "not-yours"`), then erases companion storage, legacy 26-char origin data, IndexedDB, Cache Storage, OPFS, cookies, localStorage, and Service Worker (including `POST /__alto/clear`). |
| `alto:erase-step` | `erase → parent` | `{ type, step: string }` | Progress notifications emitted by `/__alto/erase.html` as each erase stage runs, so a timed-out parent can report which step stalled. |
| `alto:erased` | `boot / erase → parent` | `{ type }` | Copy has been erased completely. |

## Backup salt storage (`appos-keep`)

Embedding sites and Alto's shell can back up their per-origin secret salt on the dedicated `appos-keep` origin so they can recover the same salted app origins if their own storage is cleared.

| Message | Direction | Payload | Description |
|---|---|---|---|
| `alto:keep-salt` | `parent → keep boot` | `{ type, salt?: string }` | Accepted only on `KEEP_LABEL` (`appos-keep`). Returns the first salt stored for `event.origin`, or persists `salt` (must match `SALT_RE`) if none was stored yet. |
| `alto:salt` | `keep boot → parent` | `{ type, salt?: string }` | Returns the kept salt for the requesting parent origin (or `undefined` if none is stored and none was provided). |

## DID move data carry (`/__alto/carry.html`)

When a signed app migrates from an old DID (`from`) to a new DID (`to`), its sandbox origin changes. Before switching the app to the new origin, the parent asks the new origin's boot page to copy storage directly from the old origin. Both origins independently verify the move (`AltoMovedFrom` / `AltoMovedTo` or signed move proof) and require zero open pages on the old origin.

| Message | Direction | Payload | Description |
|---|---|---|---|
| `alto:carry` | `parent → new boot` | `{ type, to: string, from: string, fromKey?: string, proof?: string }` | Starts carrying storage from the parent's copy of `from` to this origin (`to`). |
| `alto:carried` | `new boot → parent` | `{ type, records: number, items: number, files: number }` | Copy and verification succeeded; counts reflect IndexedDB records, `localStorage` items, and OPFS files copied. Failures send `alto:error` with `code: "carry-refused"` (permanent) or `"carry-failed"` (retryable). |
| `alto:carry-ready` | `old carry → new boot` | `{ type }` | Posted by `<oldOrigin>/__alto/carry.html` when ready. |
| `alto:carry-out` | `new boot ↔ old carry` | Request: `{ type, from, to, toKey?, proof? }` / Reply: `{ type, data?: OriginData }` | Requests packed storage from the old origin (`data` is omitted if no app ever ran there). |
| `alto:carry-done` | `new boot → old carry` | `{ type, from, to, toKey?, proof? }` | Sent after `new boot` clears, unpacks, and verifies zero missing items; prompts `old carry` to re-check that no app page opened in between. |
| `alto:carry-noted` | `old carry → new boot` | `{ type }` | Confirms zero open pages at completion. |
| `alto:carry-busy` | `old carry → new boot` | `{ type }` | At least one page of the old origin is open; retry once closed. |
| `alto:carry-refused` | `old carry → new boot` | `{ type, why: string }` | Move verification failed (wrong origin, missing move proof/document). |
| `alto:carry-failed` | `old carry → new boot` | `{ type }` | Transient read/pack error on the old origin. |

## Legacy 26 → 52-char origin migration (`/__alto/move.html`)

Temporary one-time migration for copies created before AUI-941 (26-char labels) when opened on their 52-char origin. The new origin frames `<old26Origin>/__alto/move.html` during boot (or with `drop` during erase).

| Message | Direction | Payload | Description |
|---|---|---|---|
| `alto:move-ready` | `old move → new boot` | `{ type }` | Announced by `/__alto/move.html` on a 26-char origin. |
| `alto:move-out` | `new boot ↔ old move` | Request: `{ type }` / Reply: `{ type, data?: OriginData }` | Transfers packed IndexedDB, `localStorage`, and OPFS once (`data` omitted if already marked moved). |
| `alto:move-done` | `new boot → old move` | `{ type }` | Tells the old origin that unpacking succeeded so it marks itself moved. |
| `alto:move-noted` | `old move → new boot` | `{ type }` | Old origin recorded the moved flag. |
| `alto:move-drop` | `new boot → old move` | `{ type }` | Sent during `alto:erase` so the old 26-char origin erases itself too. |
| `alto:move-dropped` | `old move → new boot` | `{ type }` | Old origin finished erasing itself. |
| `alto:move-refused` | `old move → new boot` | `{ type }` | Asking origin does not match the old origin's recorded binding. |
| `alto:move-failed` | `old move → new boot` | `{ type }` | Transient error; new origin backs off and retries on a later boot. |

## Companion origin protocol

A companion origin (`<label>-companion.<suffix>`) runs untrusted code framed directly by its owning app. It obtains the app's verified bundle from the app's injected `companionResponder` (which fetches `/__alto/companion`), verifies the bundle itself, and authorizes single-use navigations via `?alto-companion=<nonce>`.

| Message | Direction | Payload & Transferables | Description |
|---|---|---|---|
| `alto:companion-hello` | `companion → app` | `{ type, have?: string, record?: boolean }` | Asks the direct parent app frame for its current bundle record (and bytes unless `have` matches or `record: true`). |
| `alto:companion-bundle` | `app → companion` | `{ type, companion?: CompanionBundle, bundle?: ArrayBuffer, error?: string }` (`[bundle]`) | Delivers the app's verified bundle metadata and optional bytes. |
| `alto:companion-erase` | `app boot → companion` | `{ type }` | Sent instead of `alto:companion-bundle` when the app is being erased, instructing the companion origin to wipe itself. |
| `alto:companion-erased` | `companion → app boot` | `{ type, error?: string }` | Confirms companion origin erasure completed (or reports an error). |
| `alto:companion-allow` | `companion page → companion sw` | `{ type, nonce: string, bundleHash: string }` (`[port2]`) | Authorizes one navigation matching `?alto-companion=<nonce>` for `bundleHash`. |
| `alto:companion-pin` | `companion sw → companion page` | `{ type }` (`[port2]`) | Sent when a restarted companion Service Worker needs its page (`companionRelay`) to re-fetch the pinned bundle hash from the parent app. |

## Internal Service Worker messages

Messages exchanged between pages and the Service Worker inside the same sandbox origin:

| Message | Direction | Payload & Transferables | Description |
|---|---|---|---|
| `alto:warm-range` | `boot → sw` | `{ type, hash: string, parts: KeptPart[] }` (`[port2]`) | Hands prefetched range bytes directly to the active Service Worker so it warms its memory and Cache Storage in the background. Replies `true` on the port. |
| `alto:open-pages` | `carry → sw` | `{ type }` (`[port2]`) | Asks the Service Worker how many window clients of this origin are currently open (excluding the carry frame). Replies with a `number` on the port. |
| `alto:server-fetch` | `sw → app page` | `{ type, url: string, method: string, headers: [string, string][], body?: ArrayBuffer }` (`[port2]`) | Used by Next.js bundles (`@alto-os/sdk/next`): forwards a same-origin fetch from the Service Worker to the in-page server runtime and returns the response over the transferred `MessagePort`. |
