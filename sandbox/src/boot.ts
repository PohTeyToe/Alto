import { checkIdentity, IdentityError, type VerifiedIdentity } from "../../src/lib/swbn/identity";
import { ALLOWED_PARENTS, RESERVED_PREFIX, originLabel } from "./config";
import { allowedParentOrigin } from "./parent";
import {
  clearBundle,
  openStore,
  parseBundle,
  readMeta,
  sha256Hex,
  writeBundle,
  writeIdentity,
} from "./store";
import { identitySummary, verifyBundle } from "./verify";

// Protocol with the appOS parent:
//   boot   -> parent  appos:ready
//   parent -> boot    appos:open { hash, path? }  (or appos:load { bundle })
//   boot   -> parent  appos:need-bundle           if the stored hash differs
//   parent -> boot    appos:load { bundle, hash, path? }
//   `path` (optional) is where to land instead of the primary document; dev
//   reloads use it to stay on the page the app was showing.
//   boot   -> parent  appos:loaded { hash, primaryPath, cached, identity }, then navigates
//   boot   -> parent  appos:error { message }
//
// `bundle` is a Signed Web Bundle (.swbn). It is stored only after its
// signatures and identity check out for this origin (verify.ts).

const status = document.getElementById("status")!;
/** This origin's label, which names the only app it may hold. */
const label = originLabel(location.hostname);

/** How often a cached domain app's key list is re-checked, when online. */
const RECHECK_MS = 10 * 60 * 1000;
/** A re-check never holds up an open for longer than this. */
const RECHECK_WAIT_MS = 2000;

function say(text: string) {
  status.textContent = text;
}

function reply(origin: string, data: unknown) {
  window.parent.postMessage(data, origin);
}

const registration = navigator.serviceWorker
  .register("/__appos/sw.js", { scope: "/" })
  .then(() => navigator.serviceWorker.ready);

const pageLoaded =
  document.readyState === "complete"
    ? Promise.resolve()
    : new Promise((r) => addEventListener("load", r, { once: true }));

let busy = false;

/** A same-origin app path to land on, or undefined. */
function landingPath(path: unknown): string | undefined {
  if (typeof path !== "string" || !path.startsWith("/") || path.startsWith("//")) {
    return undefined;
  }
  if (path.startsWith(RESERVED_PREFIX)) return undefined;
  return path;
}

async function go(
  origin: string,
  hash: string,
  primaryPath: string,
  cached: boolean,
  identity: VerifiedIdentity,
  path?: string,
) {
  await registration;
  // The parent treats the next iframe load event as the app's, so this
  // page's own load event must already be behind us.
  await pageLoaded;
  reply(origin, {
    type: "appos:loaded",
    hash,
    primaryPath,
    cached,
    identity: identitySummary(identity),
  });
  location.replace(path ?? primaryPath);
}

function fail(origin: string, error: unknown) {
  busy = false;
  const message = error instanceof Error ? error.message : String(error);
  say(`Could not load app: ${message}`);
  reply(origin, { type: "appos:error", message });
}

/**
 * Re-checks a stored domain app against its publisher's current key list.
 * Offline or slow answers keep the cached list. A publisher that answers
 * without the signing key revokes the app: the stored copy is dropped.
 */
async function recheck(db: IDBDatabase, identity: VerifiedIdentity): Promise<VerifiedIdentity> {
  if (identity.kind !== "domain" || !navigator.onLine) return identity;
  if (Date.now() - identity.verifiedAt < RECHECK_MS) return identity;
  const fresh = checkIdentity(identity.id, identity.signers, label, { previous: identity });
  const timeout = new Promise<undefined>((r) => setTimeout(() => r(undefined), RECHECK_WAIT_MS));
  try {
    const next = await Promise.race([fresh, timeout]);
    if (!next) {
      // Finish in the background if we can; the open goes ahead.
      void fresh.then((i) => writeIdentity(db, i)).catch(() => {});
      return identity;
    }
    if (!next.offline) await writeIdentity(db, next);
    return next;
  } catch (error) {
    if (error instanceof IdentityError) await clearBundle(db);
    throw error;
  }
}

window.addEventListener("message", async (event) => {
  if (event.source !== window.parent) return;
  if (!ALLOWED_PARENTS.includes(event.origin)) return;
  const data = event.data as {
    type?: string;
    bundle?: unknown;
    hash?: unknown;
    path?: unknown;
  };
  const path = landingPath(data?.path);
  if (busy) return;

  if (data?.type === "appos:open" && typeof data.hash === "string") {
    busy = true;
    try {
      const db = await openStore();
      const meta = await readMeta(db);
      if (meta?.hash === data.hash) {
        const identity = await recheck(db, meta.identity);
        db.close();
        await go(event.origin, meta.hash, meta.primaryPath, true, identity, path);
      } else {
        db.close();
        busy = false;
        reply(event.origin, { type: "appos:need-bundle" });
      }
    } catch (error) {
      fail(event.origin, error);
    }
    return;
  }

  if (data?.type !== "appos:load") return;
  if (!(data.bundle instanceof ArrayBuffer)) {
    reply(event.origin, { type: "appos:error", message: "bundle missing" });
    return;
  }
  busy = true;
  try {
    say("Checking signature…");
    const bytes = new Uint8Array(data.bundle);
    const [hash, db] = await Promise.all([sha256Hex(bytes), openStore()]);
    const meta = await readMeta(db);
    // Verified every time, even when the bytes match what is stored: the
    // publisher's key list may have changed.
    const { inner, identity } = await verifyBundle(bytes, label, meta?.identity);
    let primaryPath = meta?.primaryPath ?? "/";
    const cached = meta?.hash === hash;
    if (cached) {
      await writeIdentity(db, identity);
    } else {
      say("Installing…");
      const parsed = parseBundle(inner);
      await writeBundle(db, parsed, hash, identity);
      primaryPath = parsed.primaryPath;
    }
    db.close();
    await go(event.origin, hash, primaryPath, cached, identity, path);
  } catch (error) {
    fail(event.origin, error);
  }
});

const parent = allowedParentOrigin();
if (!parent) {
  say("This sandbox only runs apps opened from appOS.");
} else if (!label) {
  say("This origin does not belong to an app.");
  window.parent.postMessage(
    { type: "appos:error", message: `${location.host} is not a per-app origin, so it cannot run apps.` },
    parent,
  );
} else {
  window.parent.postMessage({ type: "appos:ready" }, parent);
}
