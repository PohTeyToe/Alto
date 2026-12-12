# Apps inside apps: the threat model

An appOS app may host other appOS apps (`@assistant-ui/appos-host` in its page), at any depth. `frame-policy.ts` says who may drive an app's frame and on which origin it runs; this note says what that protects.

## Where an app runs

- **Its own origin** only when its parent is the top page: in appOS (a shell in `ALLOWED_PARENTS`), `labelSalted(did, this install's salt)` (`src/lib/origins.ts`); in a site, `labelForId(did)`. That origin holds the person's copy of the app.
- **Under a parent that is itself framed** (an app's page in appOS, a site inside appOS, a site in a site): an origin of its own for that parent, `labelIn(id, parent's origin)` (`src/lib/swbn/identity.ts`): base32 of SHA-256 of `[id, parent]` as JSON, 52 characters. A parent that is a nested app has such a label in its own origin, so the whole chain is folded in, one step at a time, and never spelled out.

So A's copy of B has its own IndexedDB, cookies, caches and service worker, and starts empty, like a website's embed of B. Nothing is shared with the person's own B in v1. The copy belongs to its direct parent: a site S that embeds B gets one copy of B under any top page that frames S (and browsers still split it by top-level site).

## What the checks are

- **Boot** (`boot.ts`): says `appos:ready` to whatever frames it, with nothing in it. The parent's first message names the parent (`event.origin`, set by the browser), and `window.parent === window.top` says whether it is the top page; it reads nothing else above it. Under a framed parent, a bundle runs only if this origin's label is `labelIn(its id, that parent)`; every other check (signatures, `appos.did`, keys, releases) then runs as on the app's own origin. On success it records the parent, and names its frame with a random token kept in the origin's sessionStorage, and the parent's origin.
- **Trust by induction.** A parent at a nested origin is that app's own code, which its own boot page placed under its own parent; at the top, appOS or a site. Nothing else can serve a page on an app's origin.
- **Service worker** (`sw.ts`): serves the stored app only if the recorded parent hashes, with the app's id, to the origin's label. A record the app itself changes serves nothing.
- **The page's agent** (`inject.ts`), first in every document the service worker serves: the page runs only in the frame its boot page named with the token, or where a shell that is the top page opened it directly (the shell's quick open; the shell is its referrer, and only the top page makes its own frames). Anywhere else it stops before the app's scripts and tells its parent only `appos:empty`. This covers a hosting app that frames an app's page directly instead of the boot page, in every browser, Firefox included.

## What a hosting app can do

- Open and load a signed bundle, or an unsigned one from its own origin, in its own copy, as any website embedder can. It sees that copy's capability calls, console output and what it renders.
- Pick the bundle: it may run another app's signed bundle in its copy, which is that app's code on an origin only this parent uses.

## What it can't do

- **Reach the person's own copy of an app.** B's own origin inside A refuses to boot, and its pages stop before they run (nested.spec.ts).
- **Reach another parent's copy.** The origin of B inside A refuses to run inside C, booted or loaded directly (nested.spec.ts).
- **Read or write the nested app's storage, or the other way round.** They are different origins (nested.spec.ts).
- **Use a shell's powers.** A nested parent is never trusted: no updates, apps from a URL, erase or takeover. appOS framed inside any page gets nothing.
- **Answer the nested app's asks.** `appos-host` in a framed page never uses its own `permissions`, `services` or `onPermissionRequest`: B's `appos:permission` and `appos:ai` go up as A's own to A's parent, and on up to appOS, which asks the person in its own UI and meters the spend against A's limit (nested.spec.ts). A hosting app that skips appos-host and answers B itself can only hand B what it has itself, which it could use directly anyway.

## An app's own frames

An app's page may frame its own pages: a plain `<iframe src="/page.html">` on the app's own origin, from its own verified bundle. There is no API for it and no runtime in it. `<AppOSApp>` stays the way to host another app.

- **The check** (`inject.ts`, before anything else in a framed page): `window.parent.location.origin === location.origin`. The browser lets a page read its parent's origin only when it is the same origin, so nothing an outer page writes (the URL, the frame's name, a message) can pass it. The agent never reads the ancestors' list for it.
- **Why it's safe.** The parent is a page that is already running on this origin, which only this app's verified bundle serves, where appOS put it. The inner page is the same app on the same storage: it gets nothing it didn't have. A page some other origin frames still stops, at any depth, so an app between the two (A → X → A) is refused as before.
- **The inner page has no shell.** The agent does nothing in it: no logs, path or keys go up, nothing from above is acted on, and it is no entry in appOS (no window, no file, no permissions of its own). Only the app's top page talks to appOS: an `appos.*` call from the inner page goes to its parent, the app's own page, and no further, so it gets no answer unless that page chooses to answer it. An app that needs a capability in an inner frame calls it from its top page and passes the result down, as it would between any two of its own windows.
- **The boot page is not part of this.** `/__appos/boot.html` framed by the app's own page names an app's origin as its parent, which makes it nested: the app would have to be on the origin made for that parent, and this isn't it. So an app's page can't act as a shell or an embedder for its own origin: no load, update, erase or takeover of its own copy.

## The companion origin

`<label>-companion.<suffix>` beside an app's `<label>.<suffix>` (`config.ts`) is for code the app runs but doesn't trust, such as an editor's extensions. Its label has a hyphen, so it is never an app's origin, and frame-policy.ts never runs there.

- **What it serves:** the app's own bundle, read-only, and nothing else. The app's page (the agent's responder, `inject.ts`) hands the bundle to a companion frame that is its own direct child and whose origin the browser names as the companion's; the companion checks the signature and hash again before storing it (`companion.ts`). An app whose manifest names no page in `appos.companion` hands over nothing.
- **What it trusts:** nothing it stores. Untrusted code runs there, so its service worker serves only bytes that hash to what the app's page vouched for in this session (held in the worker's memory, asked again from the app's page after a restart), and opens only the pages in `appos.companion`, each navigation let through once by `companion.ts`, which runs only as a direct child of the app's origin (`event.origin` and `window.parent`).
- **What it can reach:** its own storage, and the messages its app's page chooses to answer. It has no shell: the sandbox serves no boot page there (`worker.ts`), and one would match no app's label anyway; no agent, no `appos.*`. It can't read the app's storage (another origin), and it can't frame the app's pages (they stop: their parent is another origin). The shell and every embedder act only on messages from the frame they made (`event.source`), so a companion frame posting to the top page is ignored.
- **What can frame it:** its app only. Under any other parent the companion page waits for an answer that never comes, since it posts to and listens for the app's origin alone.
- **Erasing the app erases it:** the boot page frames it and answers its hello with an erase. That is all the boot page's CSP lets it frame (`worker.ts`).

## What a nested app can learn about the pages around it

- **Its direct parent's origin**: every message from the parent carries it, so appOS gives nothing away by naming it in the frame's name or the stored record.
- **Every ancestor's origin, from the browser**: Chromium (156, and Chrome 159) and WebKit list them all in `location.ancestorOrigins`, even when each frame has `referrerpolicy="no-referrer"`, which appos-host sets; that only empties `document.referrer`. Firefox (Playwright's, in CI) lists each one as `"null"` under that policy. nested.spec.ts checks this in each engine, so a browser that changes shows up.
- **Who those ancestors are**: in appOS, an app's own label is salted per install, so a parent app's origin names nothing outside that appOS, and a nested parent's label folds that salted label in. The salt reaches the sandbox only in the boot page's fragment, which the boot page removes before anything runs, and is never kept on an app's origin. In a site, an app's label is `labelForId(its DID)`, which anyone can compute for a known app; a site's apps are that site's to show anyway.
- Also what any frame sees: its size, focus and timing.

## Known limits

- A page of an app that isn't HTML (an SVG document with a script) gets no agent, so it runs wherever it is framed, and the app's own pages inside it then run too. It is still only the app's signed code on the copy that parent may open anyway; it never takes anything from the pages around it.
- appOS's prompt names the app the person opened (A), not B: B's calls are A's. Asking about B by name needs appOS to know the chain; not built.
- The frame token stays in the frame's name for the app's own reloads and links, so a page the app sends its own frame to, on another origin, could read it. Using it still takes an app that frames this app's page in the same tab.
- Voice, connections and backends aren't passed up: a nested app gets "unavailable" for them, as on a website.
- An app's own Content-Security-Policy, if it sets one, must allow the sandbox origins in `frame-src` for it to host apps. Bundles have none by default, and the sandbox's `frame-ancestors` already allows https pages.
