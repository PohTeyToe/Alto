// Same-origin endpoints the sandbox uses to check who may sign an app.
// Served by the Cloudflare Worker (sandbox/worker.ts) and, for local runs,
// by the sandbox's Vite preview server (sandbox/vite.config.ts).
//
//   GET /__appos/dns?name=_appos.<domain>&type=TXT
//       DNS-over-HTTPS JSON from Cloudflare's resolver, with the AD flag.
//   GET /__appos/did?id=<did>
//       The DID document of a did:web (https://<host>/.well-known/did.json or
//       https://<host>/<path>/did.json) or did:plc (https://plc.directory/<did>),
//       fetched server side because publishers rarely send CORS headers.
//   GET /__appos/fetch-update?type=manifest|bundle&url=<https URL>
//       An app's update manifest (updates.json) or a newer .swbn, for the
//       appOS dashboard (src/lib/updates.ts). Only for allowed dashboard
//       origins (CORS); the bytes are verified by the sandbox, not trusted.
import { parseDid } from "../src/lib/swbn/identity.ts";
import { BUNDLE_MAX_BYTES, MANIFEST_MAX_BYTES, checkUpdateUrl } from "../src/lib/swbn/updates.ts";
import { ALLOWED_PARENTS, RESERVED_PREFIX } from "./src/config.ts";

export const DNS_PATH = `${RESERVED_PREFIX}dns`;
export const DID_PATH = `${RESERVED_PREFIX}did`;
export const FETCH_UPDATE_PATH = `${RESERVED_PREFIX}fetch-update`;

const DNS_NAME_RE = /^_appos\.([a-z0-9-]+\.)+[a-z]{2,63}$/;
const DOC_MAX_BYTES = 64 * 1024;
const TIMEOUT_MS = 5000;
const CACHE_SECONDS = 60;

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

function json(body: unknown, status: number, cache = false): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": cache ? `public, max-age=${CACHE_SECONDS}` : "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

// Limited to _appos TXT records so it can't be used as an open resolver.
export async function resolveDns(url: URL, fetcher: Fetch = fetch): Promise<Response> {
  const name = (url.searchParams.get("name") ?? "").toLowerCase();
  const type = (url.searchParams.get("type") ?? "TXT").toUpperCase();
  if (type !== "TXT" || name.length > 253 || !DNS_NAME_RE.test(name)) {
    return json({ error: "only TXT lookups of _appos.<domain>" }, 400);
  }
  let upstream: Response;
  try {
    upstream = await fetcher(
      `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=TXT&do=1`,
      { headers: { accept: "application/dns-json" }, signal: AbortSignal.timeout(TIMEOUT_MS) },
    );
  } catch {
    return json({ error: "DNS lookup failed" }, 504);
  }
  const body = await upstream.text();
  return new Response(body, {
    status: upstream.status,
    headers: {
      "Content-Type": "application/dns-json",
      "Cache-Control": `public, max-age=${CACHE_SECONDS}`,
      "X-Content-Type-Options": "nosniff",
    },
  });
}

/** Reads at most `max` bytes of a body; undefined if it is bigger. */
async function readCapped(res: Response, max: number): Promise<Uint8Array | undefined> {
  const declared = Number(res.headers.get("content-length"));
  if (declared > max) return undefined;
  if (!res.body) return new Uint8Array();
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) {
      await reader.cancel().catch(() => {});
      return undefined;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

const JSON_TYPE = /^application\/(did\+ld\+json|did\+json|ld\+json|json)\s*(;|$)/i;

/**
 * Fetches a DID document. HTTPS only, no redirects at all, 64 KB at most,
 * 5 s timeout, a JSON content type. Only canonical public hosts get this
 * far (parseDid refuses ports, IP literals, localhost and other special-use
 * names); Workers can't reach private networks anyway. Answers 200 with
 * the JSON, 404 if there is none, 422 if it is for another DID, 400 for an
 * unsupported DID and 502 when the publisher could not be asked.
 */
export async function fetchDidDocument(url: URL, fetcher: Fetch = fetch): Promise<Response> {
  const did = parseDid(url.searchParams.get("id") ?? "");
  if (!did || did.method === "key") return json({ error: "id must be a did:web or did:plc" }, 400);
  const target = new URL(did.url);
  if (target.protocol !== "https:" || target.port !== "") return json({ error: "https on 443 only" }, 400);
  let res: Response;
  try {
    res = await fetcher(target.href, {
      // No redirects at all. Workers' fetch has no redirect: "error", so take
      // the 3xx as is ("manual") and refuse it below.
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { accept: "application/did+json, application/json" },
    });
  } catch {
    return json({ error: `could not fetch ${target.href} (redirects are not followed)` }, 502);
  }
  try {
    if (res.status >= 300 && res.status < 400) return json({ error: "redirects are not followed" }, 502);
    if (res.status === 404 || res.status === 410) return json({ error: `no DID document at ${target.href}` }, 404, true);
    if (!res.ok) return json({ error: `${target.host} answered ${res.status}` }, 502);
    if (!JSON_TYPE.test(res.headers.get("content-type") ?? "")) {
      return json({ error: "the DID document must be served as JSON" }, 502);
    }
    const bytes = await readCapped(res, DOC_MAX_BYTES);
    if (!bytes) return json({ error: "DID document is over 64 KB" }, 502);
    let parsed: unknown;
    try {
      parsed = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      return json({ error: "DID document is not valid JSON" }, 502);
    }
    if ((parsed as { id?: unknown } | null)?.id !== did.id) {
      // An answer, not an outage: the publisher serves no document for this DID.
      return json({ error: `the document at ${target.href} is not for ${did.id}` }, 422);
    }
    return json(parsed, 200, true);
  } finally {
    await res.body?.cancel().catch(() => {});
  }
}

const UPDATE_LIMITS = {
  manifest: { max: MANIFEST_MAX_BYTES, timeout: 10_000, label: "256 KB" },
  bundle: { max: BUNDLE_MAX_BYTES, timeout: 60_000, label: "32 MB" },
} as const;

/**
 * Fetches an update manifest or bundle for an allowed dashboard. The same
 * rules as the DID proxy: https on 443 to a public host (no IP addresses,
 * localhost or special-use names), no redirects at all, a size cap
 * (256 KB for updates.json, 32 MB for a .swbn) and a timeout (10 s, 60 s).
 * Manifests must be JSON and are re-serialized. Answers are never
 * renderable on the app's origin: octet-stream or JSON, nosniff,
 * attachment, CSP sandbox. 403 for other origins (apps on this origin
 * included: their same-origin requests carry no allowed Origin).
 */
export async function fetchUpdate(
  request: Request,
  fetcher: Fetch = fetch,
  allowed: readonly string[] = ALLOWED_PARENTS,
  devOrigins: readonly string[] = [],
): Promise<Response> {
  const url = new URL(request.url);
  const origin = request.headers.get("origin") ?? "";
  if (!allowed.includes(origin)) return json({ error: "only appOS dashboards may fetch updates" }, 403);
  const cors = { "Access-Control-Allow-Origin": origin, Vary: "Origin" };
  const fail = (error: string, status: number) => {
    const res = json({ error }, status);
    for (const [k, v] of Object.entries(cors)) res.headers.set(k, v);
    return res;
  };
  const type = url.searchParams.get("type");
  if (type !== "manifest" && type !== "bundle") return fail("type must be manifest or bundle", 400);
  const target = checkUpdateUrl(url.searchParams.get("url"), devOrigins);
  if (typeof target === "string") return fail(target, 400);
  const limit = UPDATE_LIMITS[type];
  let res: Response;
  try {
    res = await fetcher(target.href, {
      redirect: "manual",
      signal: AbortSignal.timeout(limit.timeout),
      headers: { accept: type === "manifest" ? "application/json" : "application/webbundle, */*" },
    });
  } catch {
    return fail(`could not fetch ${target.href} (redirects are not followed)`, 502);
  }
  try {
    if (res.status >= 300 && res.status < 400) return fail(`${target.href} redirects; redirects are not followed`, 502);
    if (res.status === 404 || res.status === 410) return fail(`nothing at ${target.href}`, 404);
    if (!res.ok) return fail(`${target.host} answered ${res.status}`, 502);
    let bytes: Uint8Array | undefined;
    try {
      bytes = await readCapped(res, limit.max);
    } catch {
      return fail(`${target.href} timed out or broke off`, 504);
    }
    if (!bytes) return fail(`${type === "manifest" ? "the update manifest" : "the bundle"} is over ${limit.label}`, 413);
    let body: BodyInit;
    let contentType: string;
    if (type === "manifest") {
      try {
        body = JSON.stringify(JSON.parse(new TextDecoder().decode(bytes)));
      } catch {
        return fail("the update manifest is not valid JSON", 502);
      }
      contentType = "application/json";
    } else {
      body = bytes as BodyInit;
      contentType = "application/octet-stream";
    }
    return new Response(body, {
      status: 200,
      headers: {
        ...cors,
        "Content-Type": contentType,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Disposition": "attachment",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      },
    });
  } finally {
    await res.body?.cancel().catch(() => {});
  }
}

/** Workers' edge cache, when there is one (not in Node). */
async function cached(request: Request, make: () => Promise<Response>): Promise<Response> {
  const cache = (globalThis as { caches?: { default?: Cache } }).caches?.default;
  if (!cache) return make();
  const key = new Request(request.url, { method: "GET" });
  const hit = await cache.match(key).catch(() => undefined);
  if (hit) return hit;
  const res = await make();
  if (res.headers.get("Cache-Control")?.startsWith("public")) {
    await cache.put(key, res.clone()).catch(() => {});
  }
  return res;
}

/** Answers the API paths; undefined for anything else. */
export function handleApi(
  request: Request,
  fetcher?: Fetch,
  { devUpdateOrigins = [] }: { devUpdateOrigins?: readonly string[] } = {},
): Promise<Response> | undefined {
  const url = new URL(request.url);
  if (request.method !== "GET") return undefined;
  if (url.pathname === DNS_PATH) return cached(request, () => resolveDns(url, fetcher));
  if (url.pathname === DID_PATH) {
    // The dashboard reads it too, to show who published an app a share link
    // opens (CORS for allowed dashboards only; DID documents are public).
    const origin = request.headers.get("origin") ?? "";
    return cached(request, () => fetchDidDocument(url, fetcher)).then((res) => {
      if (!ALLOWED_PARENTS.includes(origin)) return res;
      const out = new Response(res.body, res);
      out.headers.set("Access-Control-Allow-Origin", origin);
      out.headers.append("Vary", "Origin");
      return out;
    });
  }
  if (url.pathname === FETCH_UPDATE_PATH) return fetchUpdate(request, fetcher, ALLOWED_PARENTS, devUpdateOrigins);
  return undefined;
}
