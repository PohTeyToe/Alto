// Cloudflare Worker for the sandbox origin, `<app-key>.apps.auiusercontent.com`.
// Serves the built sandbox (sandbox/dist) from Workers static assets and adds
// the headers the boot page and service worker need. Paths with no file get
// index.html, the "no app here" page, which tells appOS to boot the app.
// Once the service worker is installed it answers app paths itself.
import { handleApi } from "./api";
import { ALLOWED_PARENTS, RESERVED_PREFIX } from "./src/config";

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
  /** The cloud worker's AppEntry (cloud/worker.ts), over a service binding. */
  CLOUD?: { fetch(request: Request): Promise<Response> };
}

const CLOUD_PREFIX = `${RESERVED_PREFIX}cloud/`;

const SW_PATH = `${RESERVED_PREFIX}sw.js`;
const ASSETS_PREFIX = `${RESERVED_PREFIX}assets/`;

// For the sandbox's own pages (boot page and "no app here" page). App pages
// come from the service worker and keep the headers in their bundle.
const PAGE_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "worker-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  `frame-ancestors ${ALLOWED_PARENTS.join(" ")}`,
].join("; ");

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    // App backends, on the app's own origin: same-origin for the frame, so
    // no CORS, and the cloud checks this host against the app's token.
    if (pathname.startsWith(CLOUD_PREFIX)) {
      if (!env.CLOUD) return new Response("No cloud on this sandbox.\n", { status: 404 });
      return env.CLOUD.fetch(request);
    }
    const api = handleApi(request);
    if (api) return api;
    const res = await env.ASSETS.fetch(request);
    const out = new Response(res.body, res);
    const h = out.headers;
    h.set("X-Content-Type-Options", "nosniff");
    h.set("Referrer-Policy", "no-referrer");

    if (pathname === SW_PATH) {
      // sw.js lives under /__appos/ but controls the whole origin.
      h.set("Service-Worker-Allowed", "/");
      h.set("Cache-Control", "no-cache");
    } else if (pathname.startsWith(ASSETS_PREFIX) && res.ok) {
      h.set("Cache-Control", "public, max-age=31536000, immutable");
    } else if ((h.get("Content-Type") ?? "").startsWith("text/html")) {
      h.set("Content-Security-Policy", PAGE_CSP);
      h.set("Cache-Control", "no-cache");
    }
    return out;
  },
};
