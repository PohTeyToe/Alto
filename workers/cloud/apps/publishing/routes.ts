import type { CloudExports } from "../../platform/rpc";
import { mintCall, mintDeploy, mintSign, mintSignParts, mintSignSecrets, publishApp, publishing, unpublishApp } from "./mint";
import { MAX_DEPLOY_BYTES, MintError } from "./mint-core";
import { BUNDLE_PART_BYTES } from "../deployment/deploy";
import { MAX_UPLOAD_BYTES, SECRETS_TOO_BIG } from "../deployment/secrets";
import { fail, json } from "../../answers";
import { readRequestCapped } from "../../platform/bodies";
import { log } from "../../platform/log";
import { overBuilds } from "../../platform/quota";
import { jsonBody } from "../../runtime/requests";

type Shell = { ctx: { exports: CloudExports } };

export async function mintRoute(request: Request, path: string, user: string, shell: Shell): Promise<Response> {
  const parts = path === "/cli/mint/sign-parts";
  if (request.method !== "POST" && !(parts && request.method === "PUT")) return fail("method", "POST it.", 405);
  try {
    if (parts) {
      // A build over the cap, signed in parts (mintSignParts): POST ?did=&size= starts it, PUT ?did=&id=&part=
      // sends each part, POST ?did=&id= { etags } ends it and answers the signature.
      const q = new URL(request.url).searchParams;
      const id = q.get("id");
      if (request.method === "PUT") {
        const bytes = await readRequestCapped(request, BUNDLE_PART_BYTES);
        if (!bytes) return fail("too-big", `A part is at most ${BUNDLE_PART_BYTES >> 20} MB.`, 413);
        return json(await mintSignParts(shell.ctx.exports, user, q.get("did"), { step: "part", id: id ?? "", part: Number(q.get("part")), bytes }));
      }
      if (id) {
        const body = (await jsonBody(request)) as { etags?: unknown } | null;
        const etags = body?.etags;
        if (!Array.isArray(etags) || etags.some((e) => typeof e !== "string")) return fail("bad-request", "Send the parts' etags, in order.", 400);
        return json(await mintSignParts(shell.ctx.exports, user, q.get("did"), { step: "end", id, etags: etags as string[] }));
      }
      return json(await mintSignParts(shell.ctx.exports, user, q.get("did"), { step: "begin", size: Number(q.get("size")) }));
    }
    if (path === "/cli/mint/sign-secrets") {
      // A server secrets upload's payload, signed with the key Mint holds for its app: { did, sig }.
      const payload = await readRequestCapped(request, MAX_UPLOAD_BYTES);
      if (!payload) return fail("too-big", SECRETS_TOO_BIG, 413);
      return json(await mintSignSecrets(shell.ctx.exports, user, payload));
    }
    if (path === "/cli/mint/call") {
      const body = (await jsonBody(request)) as { op?: unknown; input?: unknown } | null;
      if (!body || typeof body.op !== "string") return fail("bad-request", "Send { op, input }.", 400);
      return json(await mintCall(shell.ctx.exports, user, body.op, body.input));
    }
    const q = new URL(request.url).searchParams;
    const bytes = await readRequestCapped(request, MAX_DEPLOY_BYTES);
    if (!bytes) return fail("too-big", `A build is capped at ${MAX_DEPLOY_BYTES >> 20} MB.`, 413);
    if (!bytes.length) return fail("bad-request", "Send the app's .wbn as the body.", 400);
    if (path === "/cli/mint/sign") {
      // Only the signed bundle comes back; publishing it is the App Store upload, which takes the proof.
      const s = await mintSign(shell.ctx.exports, user, bytes);
      return new Response(s.bundle as Uint8Array<ArrayBuffer>, {
        headers: { "content-type": "application/octet-stream", "cache-control": "no-store", "x-alto-did": s.did, "x-alto-bundle-hash": s.hash, "x-alto-upload-proof": s.proof },
      });
    }
    const over = await overBuilds(shell.ctx.exports, user, bytes.length);
    if (over) return over;
    return json(await mintDeploy(shell.ctx.exports, user, { app: q.get("app") ?? "", bytes, note: q.get("note") ?? undefined, store: q.get("store") ?? undefined }));
  } catch (e) {
    if (!(e instanceof MintError)) throw e;
    // Something here didn't answer, which nobody else would see. Never who asked, nor for which app.
    if (e.status === 503) log("mint-unavailable", { path, code: e.code, cause: e.cause });
    return fail(e.code, e.message, e.status);
  }
}

/**
 * The shell's Publish (alto.town). GET /publish: the person's public name and what they published. POST
 * /publish?app= with the app's .wbn: publishes its next build, or with ?once=&name= a new app (publishApp). DELETE
 * /publish?app=: takes it off. Both
 * name whom the page asked for, ?as=: another tab may have signed someone else in since, and a publish can't be undone.
 */
export async function publishRoute(request: Request, user: string, shell: Shell): Promise<Response> {
  const q = new URL(request.url).searchParams;
  try {
    if (request.method === "GET") return json(await publishing(shell.ctx.exports, user));
    if (q.get("as") !== user) return fail("other-user", "Someone else is signed in now. Close this and open it again.", 409);
    if (request.method === "DELETE") return json(await unpublishApp(shell.ctx.exports, user, q.get("app") ?? ""));
    if (request.method !== "POST") return fail("method", "POST it.", 405);
    const bytes = await readRequestCapped(request, MAX_DEPLOY_BYTES);
    if (!bytes) return fail("too-big", `An app of over ${MAX_DEPLOY_BYTES >> 20} MB can't be published yet.`, 413);
    const over = await overBuilds(shell.ctx.exports, user, bytes.length);
    if (over) return over;
    return json(await publishApp(shell.ctx.exports, user, { bytes, app: q.get("app") ?? undefined, once: q.get("once") ?? undefined, name: q.get("name") ?? undefined }));
  } catch (e) {
    if (e instanceof MintError) return fail(e.code, e.message, e.status);
    throw e;
  }
}
