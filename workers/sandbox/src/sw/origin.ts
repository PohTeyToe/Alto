/// <reference lib="webworker" />
import { companionApp, originLabel } from "../config";
import { openStore, readOriginMeta, type OriginMeta, type RemoteMeta } from "../store";
import { labelIn, labelOnChain } from "../../../../packages/app-bundle/src/swbn/identity";

declare const self: ServiceWorkerGlobalScope;

let db: Promise<IDBDatabase> | undefined;
export function getDb() {
  db ??= openStore().then(
    (d) => {
      // Let the store be deleted or upgraded; reopen on the next request.
      d.onversionchange = () => {
        d.close();
        db = undefined;
      };
      return d;
    },
    (error) => {
      db = undefined;
      throw error;
    },
  );
  return db;
}

/** On an app's companion origin (config.ts), the app's origin: this worker then serves that app's bundle. */
export const APP_ORIGIN = companionApp(self.location.origin);
/** This origin's label; none on a companion origin, which holds whatever its app vouched for (verifiedBundle). */
export const LABEL = APP_ORIGIN ? undefined : originLabel(self.location.hostname);

/**
 * The label the stored app `id` (a DID, or an unsigned bundle's URL) is checked against: id's own label when this
 * origin's is labelIn(id, the recorded parent), or when the boot page bound this salted origin to id (boot.ts's
 * labelFor; this worker has neither the salt nor the key); else none.
 */
export async function labelFor(id: string, meta: Pick<OriginMeta, "parent" | "bound">): Promise<string | undefined> {
  const own = await labelIn(id).catch(() => undefined);
  if (!own || !LABEL) return undefined;
  if (meta.parent && LABEL === (await labelIn(id, meta.parent).catch(() => ""))) return own;
  if (meta.bound === id) return own;
  return undefined;
}

/**
 * PROOF_PATH: on a salted origin, the app the boot page bound it to and the chain it checked, `{ did, chain }`, once
 * they still hash to this origin's label. The app could write the record, but a record that doesn't hash to the label
 * proves nothing, so it gains nothing by it.
 */
export async function originProof(): Promise<Response> {
  const none = () => new Response("Not a salted origin.", { status: 404, headers: { "cache-control": "no-store" } });
  try {
    const meta = await readOriginMeta(await getDb());
    if (!LABEL || !meta.bound || !meta.chain || !(await labelOnChain(LABEL, meta.bound, meta.chain))) return none();
    return new Response(JSON.stringify({ did: meta.bound, chain: meta.chain }), { headers: { "content-type": "application/json", "cache-control": "no-store" } });
  } catch {
    return none();
  }
}

let remote: { meta: OriginMeta; app: RemoteMeta | undefined } | undefined;
/**
 * An app from a URL, if this origin is one: its stored URL and the recorded parent must hash to this
 * origin's label (no salt). Checked once per META snapshot (servedMeta).
 */
export async function remoteApp(meta: OriginMeta): Promise<RemoteMeta | undefined> {
  if (remote?.meta !== meta) {
    const r = meta.remote;
    const parent = meta.parent;
    const ok = r && LABEL && parent && LABEL === (await labelIn(r.base, parent).catch(() => ""));
    remote = { meta, app: ok ? r : undefined };
  }
  return remote.app;
}
