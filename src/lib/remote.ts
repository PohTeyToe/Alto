// Apps from a URL (decision 17): a server that serves a web app's frontend
// with a Web App Manifest. The app runs in the same sandbox as bundles, on
// <label>.apps.auiusercontent.com with label = labelForUrl(its normalized
// URL); its identity is that URL, shown as "Hosted by <host>". There is no
// signature: the sandbox serves whatever that server serves now, through
// its /__appos/remote proxy (workers/sandbox/api.ts), with the limits below.
import { isPlatformHost, isPublicHost } from "./swbn/identity";

/** Proxy limits (workers/sandbox/api.ts). */
export const REMOTE_LIMITS = {
  /** One response. */
  maxBytes: 10 * 1024 * 1024,
  /** The manifest, and the page it is linked from. */
  manifestBytes: 256 * 1024,
  /** The icon the dashboard shows. */
  iconBytes: 512 * 1024,
  timeoutMs: 20_000,
  /** Redirects followed, on the app's own origin only. */
  redirects: 5,
  /** Proxy requests a minute from one client IP to one app server (both endpoints). */
  perClientPerMinute: 120,
  /** Proxy requests a minute to one app server, from everyone. */
  perHostPerMinute: 600,
} as const;

/**
 * The content types the proxy serves (by MIME essence): what a web app's
 * frontend is made of. Anything else is refused (415), so the proxy can't
 * carry archives, media or other downloads.
 */
export function isAppContentType(type: string): boolean {
  const essence = type.split(";")[0].trim().toLowerCase();
  return (
    /^text\/(html|css|javascript|ecmascript)$/.test(essence) ||
    /^application\/(javascript|x-javascript|ecmascript|json|manifest\+json|wasm|xhtml\+xml)$/.test(essence) ||
    /^application\/[\w.-]+\+json$/.test(essence) ||
    /^image\/[\w.+-]+$/.test(essence) ||
    /^font\/[\w.+-]+$/.test(essence) ||
    /^application\/(font-woff2?|x-font-[\w.-]+|vnd\.ms-fontobject)$/.test(essence)
  );
}

/**
 * The identity of an app at `raw`: https on 443, a public host that isn't
 * appOS's own, no credentials, query or fragment; the path is a folder (a
 * last segment with a dot is a file and is dropped; one without gets a "/").
 * `devOrigins` (local runs only) also allows those http origins.
 * Returns the normalized URL, or why it can't be one.
 */
export function normalizeAppUrl(raw: unknown, devOrigins: readonly string[] = []): string | { error: string } {
  if (typeof raw !== "string" || !raw.trim()) return { error: "Enter a URL." };
  if (raw.length > 2048) return { error: "The URL is too long." };
  let url: URL;
  try {
    url = new URL(raw.trim().includes("://") ? raw.trim() : `https://${raw.trim()}`);
  } catch {
    return { error: "That is not a URL." };
  }
  if (url.username || url.password) return { error: "No credentials in app URLs." };
  const dev = devOrigins.includes(url.origin);
  if (!dev) {
    if (url.protocol !== "https:") return { error: "Apps from a URL must use https." };
    if (url.port !== "") return { error: "Apps from a URL must use the standard https port." };
    if (!isPublicHost(url.hostname)) return { error: `${url.hostname} is not a public host.` };
    if (isPlatformHost(url.hostname)) return { error: "That is an appOS address, not an app." };
  }
  let path = url.pathname;
  const last = path.slice(path.lastIndexOf("/") + 1);
  if (last.includes(".")) path = path.slice(0, path.length - last.length);
  else if (!path.endsWith("/")) path += "/";
  return `${url.origin}${path}`;
}

/** "Hosted by example.com": who an app from a URL is by. */
export function hostedBy(base: string): string {
  try {
    return `Hosted by ${new URL(base).host}`;
  } catch {
    return "Hosted on the web";
  }
}

/** True if `target` is on the app's own server (the proxy fetches nothing else). */
export function onAppServer(base: string, target: URL): boolean {
  return new URL(base).origin === target.origin;
}
