// The user's AI in their appOS account (workers/cloud/ai-account.ts), when signed
// in: one AI key, saved in Settings and synced there encrypted, and each
// app's grant and spend limit. Signed in, the shell's own AI calls go
// through the cloud too (cloudModel), so both paths spend one key against
// one limit per app; signed out, the shell calls the provider with the key
// on this device and meters locally (src/lib/ai-budget.ts).
import { loadAccount } from "./cloud";
import { accountResource } from "./account-resource";
import { clearDeviceGrant, deviceGrants, deviceScopes, claimSignedOutGrants } from "./permissions";
import { allLimits } from "./ai-budget";
import { DEFAULT_LIMIT } from "./ai-spend";
import { CapabilityError } from "./capabilities/errors";
import type { ShellModel } from "./capabilities/ai";

export type { AppPolicy as CloudPolicy, AiSummary as CloudAi } from "./ai-spend";
import type { AppPolicy as CloudPolicy, AiSummary as CloudAi } from "./ai-spend";

const ai = accountResource<CloudAi>("ai");
const call = ai.call;

async function failure(res: Response): Promise<{ code: string; message: string }> {
  const body = (await res.json().catch(() => null)) as { error?: string | { code?: string; type?: string; message?: string }; message?: string } | null;
  // The gateway's errors name a code where appOS refuses the call, else only the gateway's type (workers/cloud/ai.ts).
  if (typeof body?.error === "object") return { code: body.error.code ?? body.error.type ?? "provider", message: body.error.message ?? `The cloud answered ${res.status}.` };
  return { code: body?.error ?? "unavailable", message: body?.message ?? `The cloud answered ${res.status}.` };
}

export const onCloudAiChanged = ai.onChanged;
/** The account's AI: key saved?, policies and spend today. Null signed out. */
export const loadCloudAi = ai.load;

/** Saves the key in the account (encrypted there). Throws the cloud's refusal. */
export async function saveCloudKey(key: string): Promise<void> {
  const res = await call("/key", { method: "PUT", body: JSON.stringify({ key }) });
  if (!res.ok) throw new Error((await failure(res)).message);
  await loadCloudAi(true);
}

export async function removeCloudKey(): Promise<void> {
  await call("/key", { method: "DELETE" });
  await loadCloudAi(true);
}

/** Sets (or, null, forgets: ask again) an app's AI grant and limit in the account. Throws the account's refusal. */
export async function putAiPolicy(did: string, policy: CloudPolicy | null | undefined): Promise<void> {
  const res = await call("/apps", { method: "PUT", body: JSON.stringify({ [did]: policy ?? null }) });
  if (!res.ok) throw new Error((await failure(res)).message);
  await loadCloudAi(true);
}

/**
 * Signed in, once per page: the AI and provider grants this device made signed out (each app's AI grant and limit, its
 * GitHub and Atmosphere grants with the scopes the person was shown; src/lib/permissions.ts claimSignedOutGrants) move
 * to the account where it has none for the app, and leave the device as the account takes each: the first account that
 * signs in here claims them before any request, and a failed upload is retried to it alone. Grants made under an account are never on the device (inAccount), so a
 * Reset made on another device is never undone from here. The key on this device never goes there unasked: only
 * Settings saves it.
 */
let synced: Promise<void> | undefined;
export function syncAi(): Promise<void> {
  synced ??= (async () => {
    const account = await loadAccount();
    if (account.status !== "signed-in") return;
    const tagged = await claimSignedOutGrants(account.user.id);
    if (!Object.keys(tagged).length) return;
    const { loadCloudConnections, pushPolicy } = await import("./connections-account");
    const [cloud, conns, grants, scopes, limits] = await Promise.all([loadCloudAi(true), loadCloudConnections(true), deviceGrants(), deviceScopes(), allLimits()]);
    if (!cloud || !conns) return;
    await Promise.allSettled(
      Object.entries(tagged).flatMap(([did, caps]) =>
        caps.map(async (cap) => {
          const grant = grants[did]?.[cap];
          if (grant && cap === "ai" && !cloud.apps[did]?.policy) {
            await putAiPolicy(did, { allowed: grant === "granted", limit: limits[did] === undefined ? DEFAULT_LIMIT : limits[did]! });
          } else if (grant && (cap === "github" || cap === "atproto") && !conns.providers[cap]?.apps[did]) {
            await pushPolicy(cap, did, { allowed: grant === "granted", scopes: grant === "granted" ? scopes[did]?.[cap] ?? [] : [] });
          }
          // Taken, or the account had its own: the device's copy goes. A refusal (thrown above) keeps it for the next page.
          await clearDeviceGrant(did, cap);
        }),
      ),
    );
  })().catch(() => {});
  return synced;
}

const CODES: Record<string, CapabilityError["code"]> = {
  "no-key": "not-configured",
  "bad-key": "not-configured",
  denied: "denied",
  ask: "denied",
  "over-limit": "over-limit",
  "bad-request": "bad-request",
  rate_limit_exceeded: "rate-limited",
  invalid_request_error: "bad-request",
};

/** SSE `data:` lines to stream parts. */
function parseSse(body: ReadableStream<Uint8Array>): ReadableStream<Record<string, unknown>> {
  const dec = new TextDecoder();
  let buf = "";
  return body.pipeThrough(
    new TransformStream<Uint8Array, Record<string, unknown>>({
      transform(chunk, controller) {
        buf += dec.decode(chunk, { stream: true });
        let at: number;
        while ((at = buf.indexOf("\n\n")) >= 0) {
          const event = buf.slice(0, at);
          buf = buf.slice(at + 2);
          for (const line of event.split("\n")) {
            if (!line.startsWith("data: ")) continue;
            const part = JSON.parse(line.slice(6)) as Record<string, unknown>;
            controller.enqueue(part.type === "error" ? { type: "error", error: { message: String(part.error) } } : part);
          }
        }
      },
    }),
  );
}

/**
 * A model served by the account: the cloud calls the provider with the
 * user's key, within this app's grant and limit there, and meters it.
 */
export function cloudModel(did: string, hint: string | undefined): ShellModel {
  return {
    async doStream(options) {
      const { abortSignal, ...rest } = options as { abortSignal?: AbortSignal };
      const send = () =>
        call("/call", { method: "POST", body: JSON.stringify({ app: did, model: hint, options: rest }), signal: abortSignal });
      const res = await send();
      if (!res.ok) {
        const err = await failure(res);
        throw new CapabilityError(CODES[err.code] ?? "provider", err.message);
      }
      return { stream: parseSse(res.body!) };
    },
  };
}
