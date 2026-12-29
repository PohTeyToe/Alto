import { HASHED_FILE } from "../built-files";
import type { Env } from "./env";

/**
 * A built file this version doesn't have, from the bucket alto-built-files (scripts/built-files.mjs); undefined when it
 * isn't there. When the bucket can't be asked, a 503: a 404 would tell an open tab that the file is gone for good
 * (src/platform/browser/stale-chunks.ts). One line in the log says why, as a warning: a bucket that is down is one problem, not one a file.
 */
export async function keptFile(request: Request, env: Env, pathname: string): Promise<Response | undefined> {
  if (!env.BUILT_FILES || !HASHED_FILE.test(pathname) || (request.method !== "GET" && request.method !== "HEAD")) return undefined;
  const file = await env.BUILT_FILES.get(pathname.slice(1)).catch((e: unknown) => {
    console.warn("built file: the bucket didn't answer:", e instanceof Error ? e.message : String(e));
    return "unread" as const;
  });
  if (file === "unread") return new Response("Try again in a moment\n", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
  if (!file) return undefined;
  if (request.method === "HEAD") void file.body.cancel();
  return new Response(request.method === "HEAD" ? null : (file.body as BodyInit), {
    headers: { "Content-Type": file.httpMetadata?.contentType ?? "application/octet-stream", ETag: file.httpEtag },
  });
}

/**
 * One of the shell's scripts or styles as the build compressed it (scripts/build/brotli.ts), for a browser that takes Brotli.
 * Any other request, a Range's too, gets the file itself, which Cloudflare compresses.
 */
export async function squeezedFile(request: Request, env: Env, pathname: string): Promise<Response | undefined> {
  const type = /^\/assets\/[^/]+\.(js|css)$/.exec(pathname)?.[1];
  if (!type || request.method !== "GET" || request.headers.has("Range") || !takesBrotli(request)) return undefined;
  const res = await env.ASSETS.fetch(new Request(new URL(`${pathname}.br`, request.url)));
  if (!res.ok || (res.headers.get("Content-Type") ?? "").startsWith("text/html")) {
    void res.body?.cancel();
    return undefined;
  }
  return new Response(res.body, { headers: { "Content-Type": type === "js" ? "text/javascript" : "text/css", "Content-Encoding": "br", Vary: "Accept-Encoding" }, encodeBody: "manual" } as ResponseInit);
}

/** Whether the browser takes Brotli. Cloudflare writes the header anew for a Worker: what the browser takes is in `cf`. */
export const takesBrotli = (request: Request): boolean =>
  /\bbr\b(?!\s*;\s*q=0(?:\.0*)?(?:,|$))/.test((request as { cf?: { clientAcceptEncoding?: string } }).cf?.clientAcceptEncoding ?? request.headers.get("Accept-Encoding") ?? "");

/** A built file named by its contents' hash: the shell's, or the landing page's. */
export const isHashed = (pathname: string) => pathname.startsWith("/assets/") || pathname.startsWith("/explore/assets/");
