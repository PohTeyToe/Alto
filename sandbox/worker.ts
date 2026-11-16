// Cloudflare Worker for the sandbox origin, `<app-key>.apps.auiusercontent.com`.
// Serves the built sandbox (sandbox/dist) from Workers static assets and adds
// the headers the boot page and service worker need. Paths with no file get
// index.html, the "no app here" page, which tells appOS to boot the app.
// Once the service worker is installed it answers app paths itself.
import { ALLOWED_PARENTS, RESERVED_PREFIX } from "./src/config";

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
}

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

const DNS_PATH = `${RESERVED_PREFIX}dns`;
const DNS_NAME_RE = /^_appos\.([a-z0-9-]+\.)+[a-z]{2,63}$/;

// Same-origin DNS-over-HTTPS for app verification: forwards TXT lookups of
// `_appos.<domain>` to Cloudflare's resolver and returns its JSON answer
// (including the AD flag, set when DNSSEC validated). Limited to _appos TXT
// records so it can't be used as an open resolver.
async function resolveDns(url: URL): Promise<Response> {
  const name = (url.searchParams.get("name") ?? "").toLowerCase();
  const type = (url.searchParams.get("type") ?? "TXT").toUpperCase();
  if (type !== "TXT" || name.length > 253 || !DNS_NAME_RE.test(name)) {
    return Response.json({ error: "only TXT lookups of _appos.<domain>" }, { status: 400 });
  }
  const upstream = await fetch(
    `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=TXT&do=1`,
    { headers: { accept: "application/dns-json" } },
  );
  const body = await upstream.text();
  return new Response(body, {
    status: upstream.status,
    headers: {
      "Content-Type": "application/dns-json",
      "Cache-Control": "public, max-age=60",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;
    if (pathname === DNS_PATH) return resolveDns(url);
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
