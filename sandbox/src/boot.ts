import { ALLOWED_PARENTS } from "./config";
import {
  openStore,
  parseBundle,
  readMeta,
  sha256Hex,
  writeBundle,
} from "./store";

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

let busy = false;

window.addEventListener("message", async (event) => {
  if (event.source !== window.parent) return;
  if (!ALLOWED_PARENTS.includes(event.origin)) return;
  const data = event.data as { type?: string; bundle?: unknown };
  if (data?.type !== "appos:load" || busy) return;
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
    let primaryPath = meta?.primaryPath;
    if (meta?.hash !== hash) {
      const parsed = parseBundle(bytes);
      await writeBundle(db, parsed, hash);
      primaryPath = parsed.primaryPath;
    }
    db.close();
    await registration;
    // The parent treats the next iframe load event as the app's. Make sure
    // this page's own load event is already behind us.
    if (document.readyState !== "complete") {
      await new Promise((r) => addEventListener("load", r, { once: true }));
    }
    reply(event.origin, { type: "appos:loaded", hash });
    location.replace(primaryPath ?? "/");
  } catch (error) {
    busy = false;
    const message = error instanceof Error ? error.message : String(error);
    say(`Could not load app: ${message}`);
    reply(event.origin, { type: "appos:error", message });
  }
});

// Tell the parent we are ready, addressed to its exact origin. Delivery is
// filtered by target origin, so only an allowed parent hears it.
function parentOrigin(): string | undefined {
  const ancestor = location.ancestorOrigins?.[0];
  if (ancestor) return ancestor;
  try {
    return document.referrer ? new URL(document.referrer).origin : undefined;
  } catch {
    return undefined;
  }
}

const parent = parentOrigin();
if (parent && ALLOWED_PARENTS.includes(parent)) {
  window.parent.postMessage({ type: "appos:ready" }, parent);
} else {
  say("This sandbox only runs apps opened from appOS.");
}
