// Cloudflare Worker for the public appOS demo (wrangler.dashboard.jsonc).
// Serves the built dashboard (dist/) from Workers static assets, with SPA
// fallback, and adds security headers. The dev-only endpoints under
// /__appos/ (relay, MCP, push, pack, token) don't exist here: they answer 404
// instead of falling back to index.html.

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
}

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  // Install from URL fetches bundles from anywhere over https.
  "connect-src 'self' https:",
  "frame-src https://*.apps.auiusercontent.com",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join("; ");

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    const res = pathname.startsWith("/__appos/")
      ? new Response("Not found: this is a hosted build without the dev server.\n", {
          status: 404,
          headers: { "Content-Type": "text/plain; charset=utf-8" },
        })
      : await env.ASSETS.fetch(request);
    const out = new Response(res.body, res);
    const h = out.headers;
    h.set("X-Content-Type-Options", "nosniff");
    h.set("Referrer-Policy", "strict-origin-when-cross-origin");
    h.set("X-Frame-Options", "DENY");
    if ((h.get("Content-Type") ?? "").startsWith("text/html")) {
      h.set("Content-Security-Policy", CSP);
      h.set("Cache-Control", "no-cache");
    } else if (pathname === "/sw.js" || pathname === "/manifest.webmanifest") {
      // The PWA's service worker and manifest: always checked for updates.
      h.set("Cache-Control", "no-cache");
    } else if (pathname.startsWith("/assets/") && res.ok) {
      h.set("Cache-Control", "public, max-age=31536000, immutable");
    }
    return out;
  },
};
