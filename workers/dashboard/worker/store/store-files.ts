import { WorkerEntrypoint } from "cloudflare:workers";
import { isStoreMember, isStorePath, isTeam, normalize } from "../../store";
import { membersOnly } from "../../members-only";
import { catalogFor, feedPath, storeCatalog } from "../../store-uploads";
import { discordRefusal } from "../sign-in/discord-gate";
import type { Env, Ctx } from "../env";
import { sessionOf } from "../sign-in/session";
import { unread, withCookies } from "../answers";
import { forwardTo } from "../request";
import { appFile } from "./app-files";

// --- The App Store: assistant-ui accounts and a short list of others.
//
// Who may read the catalog (/apps/catalog.json) and the apps listed only in the store
// (/apps/<dir>/ for STORE_ONLY_DIRS): the store's own rule says. Draw stays public: its install links and
// update feed predate the store, and anyone's installed copy updates from
// it. Install links (/?install=<url>) don't go through the store.

/**
 * Whether the path asks the cloud for the newest build (/api/cloud/bundles/<DID>/latest) of an app only the store lists.
 * Its hash opens the build, so it is for members, as its feed is; its number is for anyone (a publish script builds
 * above it).
 */
export function storeOnlyLatest(pathname: string): boolean {
  const did = /^\/api\/cloud\/bundles\/([^/]+)\/latest$/.exec(pathname)?.[1];
  try {
    const feed = did && feedPath(decodeURIComponent(did));
    return !!feed && isStorePath(feed);
  } catch {
    return false;
  }
}

/** A store path's answer: the file for a member, else 401 or 403. */
export async function storeFile(request: Request, env: Env, ctx: Ctx): Promise<Response> {
  const { session, setCookies, unread: unknown } = await sessionOf(request, env, ctx);
  let res: Response;
  // Open sign-up: the store's apps are for anyone, as links open them signed out; the catalog for anyone signed in and
  // through the Discord gate; the apps it doesn't list yet for members alone.
  const path = normalize(new URL(request.url).pathname);
  const everyone = !membersOnly(env) && path !== "/apps/unpublished.json";
  const gate = everyone && path === "/apps/catalog.json" ? await discordRefusal(request, session, env, env.CLOUD, false) : null;
  if (everyone && path !== "/apps/catalog.json") {
    res = await appFile(request, env);
  } else if (unknown) {
    res = unread();
  } else if (!session) {
    res = Response.json({ error: "sign-in-required", message: "Sign in to see the App Store." }, { status: 401 });
  } else if (gate) {
    res = gate;
  } else if (!everyone && !isStoreMember(session, env.STORE_EXTRA_MEMBERS)) {
    res = Response.json(
      { error: "not-a-member", message: "The App Store is for verified @assistant-ui.com emails and a few listed others." },
      { status: 403 },
    );
  } else if (path === "/apps/catalog.json") {
    // The index is an optimization. An unavailable or slow cloud still leaves the ordinary catalog and feeds. Never the
    // file itself, which lists the team's apps too (catalogFor).
    const cloud = env.CLOUD;
    const team = isTeam(session);
    const latest = !cloud ? Promise.resolve(undefined) : storeCatalog(team, (dids) => cloud.storeHeads(dids)).catch(() => undefined);
    ctx.waitUntil(latest);
    const snapshot = await Promise.race([latest, new Promise<undefined>((resolve) => setTimeout(resolve, 500))]);
    res = Response.json(snapshot ?? catalogFor(team), { headers: { "Cache-Control": "private, no-store" } });
  } else {
    res = await appFile(request, env);
  }
  return withCookies(res, setCookies);
}

/**
 * POST /api/cloud/store/<DID>?at=&sig=: a build for a catalog app, or one over 32 MB in parts (<DID>/parts). No
 * session and no cookies go along: the cloud takes it only signed by a key the app's DID lists, with the upload signed
 * by one too (partsProof: a signed build is public), and only above the last upload. DELETE /api/cloud/store/<DID>?at=&sig= takes the app out of the
 * store, signed by its publisher (AppStore.remove).
 */
export async function storeUpload(request: Request, env: Env): Promise<Response> {
  if (!env.CLOUD) return Response.json({ error: "no-cloud" }, { status: 404 });
  const url = new URL(request.url);
  // A build over 32 MB comes in parts (the cloud's ShellEntry, "A bundle over 32 MB"): <DID>/parts, each part a PUT.
  const [, rest, parts = ""] = /^(.*?)(\/parts)?$/.exec(url.pathname.slice("/api/cloud/store/".length))!;
  const remove = request.method === "DELETE" && !parts;
  if (request.method !== "POST" && !(parts && request.method === "PUT") && !remove) return Response.json({ error: "method" }, { status: 405 });
  let did = "";
  try {
    did = decodeURIComponent(rest!);
  } catch {
    /* not a DID */
  }
  // DELETE takes an app out (AppStore.remove), one the catalog no longer lists too.
  if (!remove && !feedPath(did)) return Response.json({ error: "not-in-store", message: "The App Store doesn't list this app." }, { status: 404 });
  const headers = new Headers();
  const length = request.headers.get("content-length");
  if (length) headers.set("content-length", length);
  return forwardTo(env.CLOUD, new URL(`/api/cloud/store/${encodeURIComponent(did)}${parts}${url.search}`, url.origin), { method: request.method, headers, body: request.body });
}

/**
 * The cloud worker's way to read store-only app folders (update feeds and
 * bundles), which answer 401 to the public. Only a service binding reaches a
 * named entrypoint, so this is never a public route. GET of store paths only; a bundle there is its build's address
 * (a redirect), which the cloud reads from the bucket.
 */
export class StoreFiles extends WorkerEntrypoint<Env> {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (request.method !== "GET" || !isStorePath(url.pathname) || url.pathname.toLowerCase() === "/apps/catalog.json") {
      return new Response("Not found\n", { status: 404 });
    }
    const res = await appFile(new Request(url.href), this.env);
    if (res.status === 302) return res;
    // A missing file falls back to the SPA's index.html: that is not a feed or a bundle.
    if (!res.ok || (res.headers.get("Content-Type") ?? "").startsWith("text/html")) return new Response("Not found\n", { status: 404 });
    return res;
  }
}
