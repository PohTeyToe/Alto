// Cloudflare Worker for the sandbox origin, `<app-key>.apps.auiusercontent.com`.
// Serves the built sandbox (workers/sandbox/dist) from Workers static assets and adds
// the headers the boot page and service worker need. Paths with no file get
// index.html, the "no app here" page, which tells appOS to boot the app.
// Once the service worker is installed it answers app paths itself.
import { handleApi, type RateLimiter } from "./api";
import { EMBEDDER_SOURCES, RESERVED_PREFIX, companionApp, companionOrigin } from "./src/config";

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
  /** Apps from a URL: per client IP + app host, and per app host (wrangler.jsonc). */
  REMOTE_CLIENT_LIMIT?: RateLimiter;
  REMOTE_HOST_LIMIT?: RateLimiter;
  /** The remote-manifest endpoint, per client IP and endpoint (wrangler.jsonc). */
  PROXY_CLIENT_LIMIT?: RateLimiter;
}

/**
 * The old same-origin cloud path. Nothing serves it: a URL an app fetches
 * never reaches a backend.
 */
const CLOUD_PREFIX = `${RESERVED_PREFIX}cloud/`;

const SW_PATH = `${RESERVED_PREFIX}sw.js`;
const BOOT_PATH = `${RESERVED_PREFIX}boot.html`;
const BOOT_HASH_PATH = `${RESERVED_PREFIX}boot-hash.txt`;
const ASSETS_PREFIX = `${RESERVED_PREFIX}assets/`;
const FONTS_PREFIX = `${RESERVED_PREFIX}fonts/`;

/**
 * A sandbox page's CSP on `origin`. Its frame-ancestors are any page that may embed an app (appOS, sites and apps,
 * @assistant-ui/appos-host; app origins are https). The boot page checks the rest itself (src/frame-policy.ts): an app
 * runs only on the origin made for its parent. A companion origin's page (src/companion.ts)
 * opens only in frames of its app, so that app's origin is its one ancestor source besides the shells above it. The
 * boot page frames the app's companion origin to erase it with the app (boot.ts), and frames nothing else.
 */
export function pageCsp(origin: string, scriptHash?: string, boot = false): string {
  const app = companionApp(origin);
  const ancestors = app ? [...EMBEDDER_SOURCES, app] : EMBEDDER_SOURCES;
  return [
    "default-src 'self'",
    scriptHash ? `script-src 'self' ${scriptHash}` : "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    // The boot page reads the app's DID document from its publisher (workers/dashboard/src/lib/swbn/did-fetch.ts): no server of ours sees it.
    boot ? "connect-src 'self' https:" : "connect-src 'self'",
    "worker-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    `frame-ancestors ${ancestors.join(" ")}`,
    `frame-src ${companionOrigin(origin) ?? "'none'"}`,
  ].join("; ");
}

interface CachedAsset {
  body: ArrayBuffer;
  contentType: string;
  etag?: string;
}

const cachedAssets = new Map<string, Promise<CachedAsset | undefined>>();
/**
 * Reads a static sandbox asset once per isolate (`boot.html`, `sw.js`), skipping `env.ASSETS.fetch()` on warm hits.
 * Safe across deploys because each deployment starts fresh isolates.
 */
function loadCachedAsset(env: Env, pathname: string, url: string): Promise<CachedAsset | undefined> {
  let pending = cachedAssets.get(pathname);
  if (!pending) {
    pending = env.ASSETS.fetch(new Request(new URL(pathname, url)))
      .then(async (r) => {
        if (!r.ok) throw new Error(`${pathname}: ${r.status}`);
        return {
          body: await r.arrayBuffer(),
          contentType: r.headers.get("Content-Type") ?? "application/octet-stream",
          etag: r.headers.get("ETag") ?? undefined,
        };
      })
      .catch(() => {
        cachedAssets.delete(pathname);
        return undefined;
      });
    cachedAssets.set(pathname, pending);
  }
  return pending;
}

let bootHash: Promise<string | undefined> | undefined;
function loadBootHash(env: Env, url: string): Promise<string | undefined> {
  bootHash ??= env.ASSETS.fetch(new Request(new URL(BOOT_HASH_PATH, url)))
    .then((r) => {
      if (!r.ok) throw new Error(`${BOOT_HASH_PATH}: ${r.status}`);
      return r.text().then((t) => t.trim() || undefined);
    })
    .catch(() => {
      bootHash = undefined;
      return undefined;
    });
  return bootHash;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === BOOT_HASH_PATH) {
      return new Response("Not found.\n", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", "X-Content-Type-Options": "nosniff" } });
    }
    if (pathname.startsWith(CLOUD_PREFIX)) {
      return Response.json(
        {
          error: "no-fetch-path",
          message: "App backends have no URL. Use the backend handle from appos-client (backend.fetch, backend.connect).",
        },
        { status: 404, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } },
      );
    }
    // A companion origin (src/config.ts) has no boot page: nothing is installed, updated or erased there by a parent.
    if (pathname === BOOT_PATH && companionApp(new URL(request.url).origin)) {
      return new Response("Not found.\n", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
    }
    const api = handleApi(request, undefined, {
      remoteLimiters: { perClient: env.REMOTE_CLIENT_LIMIT, perHost: env.REMOTE_HOST_LIMIT },
      proxyLimiter: env.PROXY_CLIENT_LIMIT,
    });
    if (api) return api;
    // Serve boot.html and sw.js from isolate memory on warm hits to avoid the per-request env.ASSETS.fetch() subrequest.
    if ((request.method === "GET" || request.method === "HEAD") && (pathname === BOOT_PATH || pathname === SW_PATH)) {
      const [asset, hash] = await Promise.all([
        loadCachedAsset(env, pathname, request.url),
        pathname === BOOT_PATH ? loadBootHash(env, request.url) : Promise.resolve(undefined),
      ]);
      if (asset) {
        if (pathname === BOOT_PATH && !hash) {
          return new Response("The sandbox couldn't read its boot page's script hash. Try again.\n", {
            status: 503,
            headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Retry-After": "5" },
          });
        }
        const headers = new Headers({
          "Content-Type": asset.contentType,
          "Cache-Control": "no-cache",
          "X-Content-Type-Options": "nosniff",
          "Referrer-Policy": "no-referrer",
        });
        if (asset.etag) headers.set("ETag", asset.etag);
        if (pathname === SW_PATH) {
          // sw.js lives under /__appos/ but controls the whole origin.
          headers.set("Service-Worker-Allowed", "/");
        } else {
          headers.set("Content-Security-Policy", pageCsp(new URL(request.url).origin, hash, true));
        }
        if (asset.etag && request.headers.get("If-None-Match") === asset.etag) {
          return new Response(null, { status: 304, headers });
        }
        headers.set("Content-Length", String(asset.body.byteLength));
        return new Response(request.method === "HEAD" ? null : asset.body, { status: 200, headers });
      }
    }
    const res = await env.ASSETS.fetch(request);
    // appos-ui's fonts (vite.config.ts): a name that isn't one is a 404, never the "no app here" page in its place.
    if (pathname.startsWith(FONTS_PREFIX) && (res.headers.get("Content-Type") ?? "").startsWith("text/html")) {
      return new Response("Not found.\n", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", "X-Content-Type-Options": "nosniff" } });
    }
    const out = new Response(res.body, res);
    const h = out.headers;
    h.set("X-Content-Type-Options", "nosniff");
    h.set("Referrer-Policy", "no-referrer");

    if (pathname === SW_PATH) {
      // sw.js lives under /__appos/ but controls the whole origin.
      h.set("Service-Worker-Allowed", "/");
      h.set("Cache-Control", "no-cache");
    } else if ((pathname.startsWith(ASSETS_PREFIX) || pathname.startsWith(FONTS_PREFIX)) && res.ok) {
      h.set("Cache-Control", "public, max-age=31536000, immutable");
    } else if ((h.get("Content-Type") ?? "").startsWith("text/html")) {
      const hash = pathname === BOOT_PATH ? await loadBootHash(env, request.url) : undefined;
      // The boot page's one script is inline: without its hash in the CSP it can't run. A 503 the service worker
      // doesn't cache (refreshBoot keeps only ok answers), never a dead page it would serve again.
      if (pathname === BOOT_PATH && res.ok && !hash) {
        return new Response("The sandbox couldn't read its boot page's script hash. Try again.\n", {
          status: 503,
          headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Retry-After": "5" },
        });
      }
      h.set("Content-Security-Policy", pageCsp(new URL(request.url).origin, hash, pathname === BOOT_PATH));
      h.set("Cache-Control", "no-cache");
    }
    return out;
  },
};
