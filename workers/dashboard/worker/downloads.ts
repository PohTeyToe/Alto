import type { Env } from "./env";

/** /static/video/<name>-<the start of its SHA-256>.mp4: a video of the site, which is in the bucket. The assets binding answers no ranges. */
export const SITE_VIDEO = /^\/static\/(video\/[a-z0-9-]+-[0-9a-f]{12}\.mp4)$/;

/** GET or HEAD of one, for anyone, by the range asked for, as Safari plays no video it can't have in parts. Its name is its bytes', so it is kept for good. */
export async function siteVideo(request: Request, env: Env, key: string): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") return new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } });
  const notFound = () => new Response("Not found\n", { status: 404, headers: { "Cache-Control": "no-store" } });
  const info = await env.DOWNLOADS?.head(key);
  if (!info) return notFound();
  const headers = new Headers({ "Content-Type": "video/mp4", ETag: info.httpEtag, "Cache-Control": "public, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff" });
  return immutableFile(request, env, key, info.size, headers, notFound);
}

async function immutableFile(request: Request, env: Env, key: string, size: number, headers: Headers, notFound: () => Response): Promise<Response> {
  headers.set("Accept-Ranges", "bytes");
  const match = request.headers.get("If-Range");
  // "-n" is the last n bytes; "n-" runs to the end. Anything else, several ranges too, gets the whole file.
  const [, from, to] = (request.method === "GET" && (match === null || match === headers.get("ETag")) && /^bytes=(\d*)-(\d*)$/.exec(request.headers.get("Range") ?? "")) || [];
  let start = 0, end = size - 1;
  const part = !!(from || to);
  if (part) {
    start = from ? Number(from) : Math.max(size - Number(to), 0);
    end = from && to ? Math.min(Number(to), size - 1) : size - 1;
    if (start > end) return new Response(null, { status: 416, headers: { "Accept-Ranges": "bytes", "Content-Range": `bytes */${size}` } });
    headers.set("Content-Range", `bytes ${start}-${end}/${size}`);
  }
  headers.set("Content-Length", String(end - start + 1));
  if (request.method === "HEAD") return new Response(null, { headers });
  const object = await env.DOWNLOADS!.get(key, part ? { range: { offset: start, length: end - start + 1 } } : undefined);
  return object ? new Response(object.body, { status: part ? 206 : 200, headers }) : notFound();
}

/** What's new's files: the days, each of them, and the feed. */
export const WHATS_NEW_FILE = /^\/(whats-new\/(?:(?:index|\d{4}-\d\d-\d\d)\.json|feed\.xml))$/;

/** GET or HEAD of one, for anyone, other sites too. They change without a release, today's every hour, so a browser asks each time. */
export async function whatsNewFile(request: Request, env: Env, key: string): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") return new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } });
  const object = await env.DOWNLOADS?.get(key);
  if (!object) return new Response("Not found\n", { status: 404, headers: { "Cache-Control": "no-store" } });
  if (request.method === "HEAD") void object.body.cancel();
  return new Response(request.method === "HEAD" ? null : object.body, {
    headers: { "Content-Type": key.endsWith(".xml") ? "application/rss+xml; charset=utf-8" : "application/json", "Cache-Control": "no-cache", ETag: object.httpEtag, "Access-Control-Allow-Origin": "*", "X-Content-Type-Options": "nosniff" },
  });
}

/** The Mac apps people download, by their folder in the site and in the bucket: Alto, and Agentbase, whose place it takes. */
const MAC_APPS: Record<string, string> = { desktop: "Alto", agentbase: "Agentbase" };
/** /<folder>/<name>-mac.zip or .dmg, a build's own of either, or the manifest that names the newest (each app's release). */
const MAC_FILE = /^\/(desktop|agentbase)\/((Alto|Agentbase)-mac(-[0-9a-f]{16})?\.(zip|dmg|json|blocks|runtime))$/;

/**
 * GET or HEAD of those, for anyone: the download people get, and installed apps' updates. <name>-mac.zip is the newest
 * build's zip, the one <name>-mac.json names as `file`, and <name>-mac.dmg its disk image, `dmg.file` there, or that
 * zip while it has none; each build's own keep.
 */
export async function macDownload(request: Request, env: Env, pathname: string): Promise<Response> {
  const notFound = () => Response.json({ error: "not-found" }, { status: 404 });
  const [, folder, name, app, build, kind] = MAC_FILE.exec(pathname) ?? [];
  if (!folder || !name || MAC_APPS[folder] !== app || (build && kind === "json") || !env.DOWNLOADS) return notFound();
  if ((kind === "blocks" || kind === "runtime") && (!build || app !== "Alto")) return notFound();
  if (request.method !== "GET" && request.method !== "HEAD") return new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } });
  let file = name;
  if (!build && kind !== "json") {
    const manifest = await env.DOWNLOADS.get(`${folder}/${app}-mac.json`);
    const newest = manifest && (await manifest.json<{ file?: unknown; dmg?: { file?: unknown } }>());
    // A new build is out as a zip some minutes before its disk image is: the image's address leads to that meanwhile.
    if (kind === "dmg" && newest?.file && !newest.dmg) return new Response(null, { status: 302, headers: { Location: `/${folder}/${app}-mac.zip`, "Cache-Control": "no-store" } });
    const named = kind === "zip" ? newest?.file : newest?.dmg?.file;
    const [, , , of, , as] = (typeof named === "string" && MAC_FILE.exec(`/${folder}/${named}`)) || [];
    if (typeof named !== "string" || of !== app || as !== kind) return notFound();
    file = named;
  }
  const key = `${folder}/${file}`;
  const download = request.method === "GET" && !(build && request.headers.has("Range")) ? await env.DOWNLOADS.get(key) : undefined;
  const object = download === undefined ? await env.DOWNLOADS.head(key) : download;
  if (!object) return notFound();
  const headers = new Headers({
    "Content-Type": object.httpMetadata?.contentType ?? { json: "application/json", blocks: "application/octet-stream", runtime: "application/zip", zip: "application/zip", dmg: "application/x-apple-diskimage" }[kind!]!,
    "Content-Length": String(object.size),
    ETag: object.httpEtag,
    // A build's own never change; the newest ones and the manifest do.
    "Cache-Control": build ? "public, max-age=31536000, immutable" : "no-cache",
    "X-Content-Type-Options": "nosniff",
  });
  if (kind === "zip" || kind === "dmg") headers.set("Content-Disposition", `attachment; filename="${app}.${kind}"`);
  if (build) {
    if (!download) return immutableFile(request, env, key, object.size, headers, notFound);
    headers.set("Accept-Ranges", "bytes");
  }
  return new Response(download?.body ?? null, { headers });
}
