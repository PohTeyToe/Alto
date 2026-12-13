import { STORE_PAGE } from "./store";

declare global {
  interface Window {
    apposCatalog?: Promise<Response>;
    apposStarted?: boolean;
  }
}

// The build inlines this before the modules. csp.ts permits its exact hash.
// A native preload can fetch a private, no-store response twice. Hand loadCatalog one promise instead.
// Check React only on reload or if the entry never ran. This also reaches installations still controlled by an
// older service worker. The browser can also reload from memory without asking the worker for React.
// Evict only damaged copies. The worker caches the integrity-checked replacement, even from the HTTP cache offline.
export const STARTUP = `if (${STORE_PAGE}.test(location.pathname)) {
  window.apposCatalog = fetch("/apps/catalog.json", { cache: "no-cache" });
  window.apposCatalog.catch(() => {});
}
if (navigator.serviceWorker?.controller) addEventListener("load", async () => {
  if (window.apposStarted && performance.getEntriesByType("navigation")[0]?.type !== "reload") return;
  async function repair() {
    const link = document.querySelector('link[rel="modulepreload"][integrity][href^="/assets/appos-react-"]');
    if (!link) return;
    const { href, integrity } = link;
    let damaged = false;
    for (const name of await caches.keys()) {
      if (!name.startsWith("appos-shell-")) continue;
      const cache = await caches.open(name);
      const hit = await cache.match(href, { ignoreVary: true });
      if (!hit) continue;
      const hash = await hit.arrayBuffer().then(bytes => crypto.subtle.digest("SHA-256", bytes), () => null);
      if (hash && "sha256-" + btoa(String.fromCharCode(...new Uint8Array(hash))) === integrity) continue;
      await cache.delete(href, { ignoreVary: true });
      damaged = true;
    }
    if (!damaged) return false;
    const fetchCopy = cache => fetch(href, { cache, integrity });
    const fresh = await fetchCopy("force-cache").catch(() => fetchCopy("reload"));
    return fresh.ok;
  }
  const repaired = await repair().catch(() => false);
  if (window.apposStarted) return;
  if (repaired) location.reload();
  else document.getElementById("root").textContent = "Couldn't start appOS. Reconnect and reload.";
}, { once: true });`;
