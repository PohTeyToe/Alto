/// <reference lib="webworker" />
import { ALLOWED_PARENTS, RESERVED_PREFIX, originLabel } from "./config";
import { agentScript, injectIntoHtml } from "./inject";
import { lookup, openStore, readMeta, readSignedBundle, toResponse, type StoredResponse } from "./store";
import { verifyStored } from "../../src/lib/swbn/verify";

declare const self: ServiceWorkerGlobalScope;

let db: Promise<IDBDatabase> | undefined;
function getDb() {
  db ??= openStore().then(
    (d) => {
      // Let the store be deleted or upgraded; reopen on the next request.
      d.onversionchange = () => {
        d.close();
        db = undefined;
      };
      return d;
    },
    (error) => {
      db = undefined;
      throw error;
    },
  );
  return db;
}

const AGENT = agentScript(ALLOWED_PARENTS);
const LABEL = originLabel(self.location.hostname);

let verified = false;
/**
 * True if the stored bundle checks out for this origin: its .swbn is read
 * back and its signatures, SHA-512, appos.did and label are checked again
 * (verify.ts), so nothing unverified is ever served. Once true it stays
 * true for this worker: the label can't change, and a revoked app's
 * records are deleted.
 */
async function storeIsVerified(database: IDBDatabase): Promise<boolean> {
  if (verified) return true;
  const meta = await readMeta(database);
  if (!LABEL || !meta) return false;
  try {
    await verifyStored(await readSignedBundle(database, meta.bundleHash), meta.bundleHash, LABEL, meta.identity);
    verified = true;
  } catch (error) {
    console.error("[appos] stored app failed verification", error);
  }
  return verified;
}

/** Serves a stored response; HTML documents get the log/location agent. */
function serve(record: StoredResponse): Response {
  const type = Object.entries(record.headers).find(
    ([k]) => k.toLowerCase() === "content-type",
  )?.[1];
  if (!type?.toLowerCase().startsWith("text/html") || record.status !== 200) {
    return toResponse(record);
  }
  const html = injectIntoHtml(new TextDecoder().decode(record.body), AGENT);
  const headers = Object.fromEntries(
    Object.entries(record.headers).filter(([k]) => k.toLowerCase() !== "content-length"),
  );
  return new Response(html, { status: record.status, headers });
}

function text(status: number, body: string) {
  return new Response(body, {
    status,
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}

// The boot page and its assets are served cache-first, then refreshed in
// the background, so opening an app never waits on the network for them.
const BOOT_CACHE = "appos-boot";
const BOOT_PAGE = `${RESERVED_PREFIX}boot.html`;
const SW_PATH = `${RESERVED_PREFIX}sw.js`;
const CLOUD_PREFIX = `${RESERVED_PREFIX}cloud/`;
const API_PATHS = new Set([`${RESERVED_PREFIX}dns`, `${RESERVED_PREFIX}did`, `${RESERVED_PREFIX}fetch-update`]);

/** Fetches boot.html and everything it references, and drops stale assets. */
async function refreshBoot(): Promise<void> {
  const cache = await caches.open(BOOT_CACHE);
  const page = await fetch(BOOT_PAGE, { cache: "no-cache" });
  if (!page.ok) return;
  const html = await page.clone().text();
  const assets = [
    ...html.matchAll(/(?:src|href)="([^"]*\/__appos\/assets\/[^"]+)"/g),
  ].map((m) => new URL(m[1], self.location.origin).pathname);
  await Promise.all(
    assets.map(async (path) => {
      if (await cache.match(path)) return;
      const res = await fetch(path, { cache: "no-cache" });
      if (res.ok) await cache.put(path, res);
    }),
  );
  await cache.put(BOOT_PAGE, page);
  const keep = new Set([BOOT_PAGE, ...assets]);
  for (const request of await cache.keys()) {
    if (!keep.has(new URL(request.url).pathname)) await cache.delete(request);
  }
}

async function serveBootFile(event: FetchEvent, path: string) {
  const cache = await caches.open(BOOT_CACHE);
  const hit = await cache.match(path);
  if (hit) {
    // Hashed assets never change; only the page needs revalidating.
    if (path === BOOT_PAGE) event.waitUntil(refreshBoot().catch(() => {}));
    return hit;
  }
  const res = await fetch(event.request);
  if (res.ok && path !== BOOT_PAGE) await cache.put(path, res.clone());
  return res;
}

self.addEventListener("install", (event) => {
  event.waitUntil(refreshBoot().catch(() => {}));
  void self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  if (event.request.method !== "GET" && event.request.method !== "HEAD") {
    return;
  }
  if (url.pathname.startsWith(RESERVED_PREFIX)) {
    // The service worker script and the verification endpoints always go
    // to the network, never through the boot cache.
    // So does the old cloud path, which the server refuses: backends have no URL.
    if (url.pathname === SW_PATH || API_PATHS.has(url.pathname) || url.pathname.startsWith(CLOUD_PREFIX)) return;
    event.respondWith(
      serveBootFile(event, url.pathname).catch(() => fetch(event.request)),
    );
    return;
  }

  event.respondWith(
    (async () => {
      try {
        const database = await getDb();
        const record = (await storeIsVerified(database))
          ? await lookup(database, url.pathname, { navigate: event.request.mode === "navigate" })
          : undefined;
        if (record) return serve(record);
        // Nothing stored for this origin: let the server's "no app here"
        // page answer, which tells appOS to boot the app the long way.
        if (event.request.mode === "navigate") return fetch(event.request);
        return text(404, "Not found in bundle");
      } catch (error) {
        return text(500, `appOS sandbox error: ${error}`);
      }
    })(),
  );
});
