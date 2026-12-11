# Apps inside apps: the threat model

An appOS app may host other appOS apps (`@assistant-ui/appos-host` in its page), at any depth. `frame-policy.ts` says who may drive an app's frame and on which origin it runs; this note says what that protects.

## Where an app runs

- **Its own origin**, `labelForId(did)`, only right under appOS (a shell in `ALLOWED_PARENTS`) or in a site that is the top page. That origin holds the person's copy of the app.
- **Anywhere deeper** (appOS → A → B, appOS → A → a site → B, a site in a site, any depth): an origin of its own for that exact chain, `labelIn(id, chain)` (`src/lib/swbn/identity.ts`). The chain is every origin around the frame, nearest first, as `location.ancestorOrigins` lists them. The label is base32 of SHA-256 of `[id, ...chain]` as JSON, 52 characters at any depth, never equal to an app's own label.
- Browsers without `location.ancestorOrigins` (Firefox) get no embeds, as before.

So A's copy of B has its own IndexedDB, cookies, caches and service worker, and starts empty, like a website's embed of B. Nothing is shared with the person's own B in v1.

## What the checks are

- **Boot** (`boot.ts`, `labelFor`): nested, a bundle runs only if this origin's label is `labelIn(its id, the ancestors this frame sees now)`. Every other check (signatures, `appos.did`, keys, releases) then runs as on the app's own origin. On success it records the chain.
- **Service worker** (`sw.ts`): serves the stored app only if the recorded chain hashes, with the app's id, to the origin's label. A record the app itself changes serves nothing.
- **The page's agent** (`inject.ts`), first in every document the service worker serves: on a nested origin the page stops before the app's scripts unless its ancestors are exactly the recorded chain; on an app's own origin it stops when any app or appOS is around it other than as its direct shell. This covers a hosting app that frames an app's page directly instead of the boot page.
- **Without ancestors** (Firefox), the agent can't see who framed the page, so it runs only in a frame the boot page named (`window.name`) with this origin's random token, kept in its sessionStorage (`markFrame` in `boot.ts`). The boot page there accepts only a shell, known by its referrer. A frame another page makes carries a name that page chose, so an app that frames another app's page directly gets a stopped page (nested.spec.ts, Firefox).

## What a hosting app can do

- Open and load a signed bundle, or an unsigned one from its own origin, in its own copy, as any website embedder can. It sees that copy's capability calls, console output and what it renders.
- Pick the bundle: it may run another app's signed bundle in its copy, which is that app's code on an origin only this chain uses.

## What it can't do

- **Reach the person's own copy of an app.** B's own origin inside A refuses to boot, and its pages stop before they run (nested.spec.ts).
- **Reach another chain's copy.** The origin of B inside A refuses to run inside C, booted or loaded directly (nested.spec.ts).
- **Read or write the nested app's storage, or the other way round.** They are different origins (nested.spec.ts).
- **Use a shell's powers.** A nested parent is never trusted: no updates, apps from a URL, erase or takeover. appOS framed inside an app gets nothing.
- **Answer the nested app's asks.** `appos-host` inside another page (`nestedChain`) never uses its own `permissions`, `services` or `onPermissionRequest`: B's `appos:permission` and `appos:ai` go up as A's own to A's parent, and on up to appOS, which asks the person in its own UI and meters the spend against A's limit (nested.spec.ts). A hosting app that skips appos-host and answers B itself can only hand B what it has itself, which it could use directly anyway.

## Known limits

- appOS's prompt names the app the person opened (A), not B: B's calls are A's. Asking about B by name needs appOS to know the chain; not built.
- The frame token stays in the frame's name for the app's own reloads and links, so a page the app sends its own frame to, on another origin, could read it. Using it still takes framing that page inside appOS from an app, in Firefox.
- Voice, connections and backends aren't passed up: a nested app gets "unavailable" for them, as on a website.
- An app's own Content-Security-Policy, if it sets one, must allow the sandbox origins in `frame-src` for it to host apps. Bundles have none by default, and the sandbox's `frame-ancestors` already allows https pages.
