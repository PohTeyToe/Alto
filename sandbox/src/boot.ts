import { ALLOWED_PARENTS, RESERVED_PREFIX } from "./config";
import { allowedParentOrigin } from "./parent";
import {
  openStore,
  parseBundle,
  readMeta,
  sha256Hex,
  writeBundle,
} from "./store";

// Protocol with the appOS parent:
//   boot   -> parent  appos:ready
//   parent -> boot    appos:open { hash, path? }  (or appos:load { bundle })
//   boot   -> parent  appos:need-bundle           if the stored hash differs
//   parent -> boot    appos:load { bundle, hash, path? }
//   `path` (optional) is where to land instead of the primary document; dev
//   reloads use it to stay on the page the app was showing.
//   boot   -> parent  appos:loaded { hash, primaryPath, cached }, then navigates
//   boot   -> parent  appos:error { message }

const status = document.getElementById("status")!;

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
  path?: string,
) {
  await registration;
  // The parent treats the next iframe load event as the app's, so this
  // page's own load event must already be behind us.
  await pageLoaded;
  reply(origin, { type: "appos:loaded", hash, primaryPath, cached });
  location.replace(path ?? primaryPath);
}

function fail(origin: string, error: unknown) {
  busy = false;
  const message = error instanceof Error ? error.message : String(error);
  say(`Could not load app: ${message}`);
  reply(origin, { type: "appos:error", message });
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
      db.close();
      if (meta?.hash === data.hash) {
        await go(event.origin, meta.hash, meta.primaryPath, true, path);
      } else {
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
    say("Installing…");
    const bytes = new Uint8Array(data.bundle);
    const [hash, db] = await Promise.all([sha256Hex(bytes), openStore()]);
    const meta = await readMeta(db);
    let primaryPath = meta?.primaryPath ?? "/";
    const cached = meta?.hash === hash;
    if (!cached) {
      const parsed = parseBundle(bytes);
      await writeBundle(db, parsed, hash);
      primaryPath = parsed.primaryPath;
    }
    db.close();
    await go(event.origin, hash, primaryPath, cached, path);
  } catch (error) {
    fail(event.origin, error);
  }
});

const parent = allowedParentOrigin();
if (parent) {
  window.parent.postMessage({ type: "appos:ready" }, parent);
} else {
  say("This sandbox only runs apps opened from appOS.");
}
