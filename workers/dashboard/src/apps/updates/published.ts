import { DEV_ORIGINS } from "./dev-origins";
import { readCapped } from "../../../../../packages/app-bundle/src/swbn/did-fetch";
import { UpdateError, checkUpdateUrl, fetchPublished, parseUpdateManifest } from "../../../../../packages/app-bundle/src/swbn/updates";
import { signedInFetch } from "../../platform/cloud/request";
import { message } from "./feed";

/** A feed or build as the update checks read it: from this origin with the sign-in, else straight from its host. */
export async function publishedFetch(type: "manifest" | "bundle", url: string): Promise<Uint8Array> {
  // A feed on this dashboard's own origin goes with the sign-in: App Store apps' feeds are for signed-in members only
  // (workers/dashboard/store.ts). Everything else is read straight from its host, which must send CORS (no proxy: AUI-856).
  const own = new URL(url).origin === location.origin;
  if (!own) {
    const checked = checkUpdateUrl(url, DEV_ORIGINS);
    if (typeof checked === "string") throw new UpdateError(`The update URL is not allowed: ${checked}.`);
    return fetchPublished(checked, type).catch((error: unknown) => {
      throw new UpdateError(message(error));
    });
  }
  let res: Response;
  try {
    res = await signedInFetch(url, { cache: "no-store" });
  } catch (error) {
    throw new UpdateError(`Could not reach the update server: ${message(error)}`);
  }
  if (!res.ok) {
    // Its body, too, gets MANIFEST_BODY_MS: an error that stalls mid-body says only its status.
    const detail = await readCapped(res, ERROR_BODY_MAX, MANIFEST_BODY_MS)
      .then((bytes) => {
        const j = JSON.parse(new TextDecoder().decode(bytes)) as { error?: unknown; message?: unknown };
        return typeof j?.message === "string" ? j.message : typeof j?.error === "string" ? j.error : undefined;
      })
      .catch(() => undefined);
    throw new UpdateError(detail ?? `Something went wrong (${res.status}). Try again.`);
  }
  if (type === "bundle") return new Uint8Array(await res.arrayBuffer());
  // A manifest is small: one whose body stalls after its headers gives up after MANIFEST_BODY_MS and lets go of the
  // request, as a cross-origin read does (fetchPublished), so it never holds up the other apps' checks behind it.
  const bytes = await readCapped(res, Number.POSITIVE_INFINITY, MANIFEST_BODY_MS).catch(() => {
    throw new UpdateError("The update server stopped sending the manifest.");
  });
  return bytes!;
}

/** How long a manifest's body may take on this origin, once its headers came. */
const MANIFEST_BODY_MS = 10_000;
/** The most of an error's body read for its message. */
const ERROR_BODY_MAX = 64 * 1024;

export async function feedEntries(url: string) {
  const bytes = await publishedFetch("manifest", url);
  return parseUpdateManifest(JSON.parse(new TextDecoder().decode(bytes)), url, DEV_ORIGINS);
}
