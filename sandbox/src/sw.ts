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
      const record = await lookup(await getDb(), url.pathname, {
        navigate: event.request.mode === "navigate",
      });
      if (record) return toResponse(record);
      return new Response("Not found in bundle", {
        status: 404,
        headers: { "content-type": "text/plain; charset=utf-8" },
      });
    })(),
  );
});
