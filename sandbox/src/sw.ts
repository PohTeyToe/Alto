/// <reference lib="webworker" />
import { RESERVED_PREFIX } from "./config";
import { lookup, openStore, toResponse } from "./store";

declare const self: ServiceWorkerGlobalScope;

let db: Promise<IDBDatabase> | undefined;
function getDb() {
  db ??= openStore().catch((error) => {
    db = undefined;
    throw error;
  });
  return db;
}

function text(status: number, body: string) {
  return new Response(body, {
    status,
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}

self.addEventListener("install", () => {
  void self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith(RESERVED_PREFIX)) return;
  if (event.request.method !== "GET" && event.request.method !== "HEAD") {
    return;
  }

  event.respondWith(
    (async () => {
      try {
        const record = await lookup(await getDb(), url.pathname, {
          navigate: event.request.mode === "navigate",
        });
        if (record) return toResponse(record);
        return text(404, "Not found in bundle");
      } catch (error) {
        return text(500, `appOS sandbox error: ${error}`);
      }
    })(),
  );
});
