import { readRefusal } from "../../platform/cloud/refusal";
import { isRole, type Role } from "../../lib/live-workers/model";
import { ROLE_HEADER } from "../../../../../packages/protocol/src/cloud-headers";

/** Whether one of the app server's model calls since `since` (the cloud's ms) was refused, and why. */
export async function aiRefusedSince(did: string, since: string): Promise<string | null> {
  const res = await fetch(`/api/cloud/ai/refused?app=${encodeURIComponent(did)}&since=${encodeURIComponent(since)}`, {
    credentials: "same-origin",
    cache: "no-store",
  }).catch(() => undefined);
  if (!res?.ok) return null;
  return ((await res.json().catch(() => null)) as { refused?: string | null } | null)?.refused ?? null;
}

/**
 * What a frame's backend call found about the person's access: an answer, signed out, the sign-in not readable just
 * now, no answer from the cloud, not a member, or no such file (deleted, or never there). `liveWorker`: the LiveWorker the call went to. Other refusals say nothing of it. `role`: their
 * role in it now, on an answer that says it (the cloud's x-alto-role; a WebSocket's opening can't).
 */
/**
 * `server`: the call was to the app's server (a route handler), which needs the person signed in. `making`: it was to make
 * a file (liveWorkers.create).
 */
export type Access = { /** A draft made without an account is shut for today (guest.ts DAY_OVER). */ day?: true; state: "ok" | "signed-out" | "unreachable" | "no-answer" | "not-member" | "missing"; liveWorker?: string; role?: Role; server?: true; making?: true };

export const liveWorkerOf = (path: string) => {
  const m = /^\/actor\/([^/?]+)/.exec(path);
  return m ? decodeURIComponent(m[1]) : undefined;
};

/** What an answer to a frame's backend call at `path` says about the person's access. */
export async function accessOf(res: Response, path: string): Promise<Access | undefined> {
  const liveWorker = liveWorkerOf(path);
  const server = path.startsWith("/server/");
  const making = /^\/actors\/[^/?]/.test(path);
  const at = (state: Access["state"]): Access => ({ state, ...(liveWorker && { liveWorker }), ...(server && { server: true as const }), ...(making && { making: true as const }) });
  if (res.ok || res.status === 101) {
    const role = res.headers.get(ROLE_HEADER);
    return isRole(role) && liveWorker ? { ...at("ok"), role } : at("ok");
  }
  if (res.status === 429 && liveWorker && ((await res.clone().json().catch(() => null)) as { error?: string } | null)?.error === "guest-day") return { ...at("ok"), day: true };
  if (res.status !== 401 && res.status !== 403 && res.status !== 404 && res.status < 500) return undefined;
  const err = (await res.clone().json().catch(() => null)) as { error?: string } | null;
  if (res.status === 401 && err?.error === "signed-out") return at("signed-out");
  if (res.status === 503 && err?.error === "unreachable") return at("unreachable");
  // Any other failure of the host's, or no answer from it ("no-answer"): but for one not added here ("no-host"), which
  // trying again doesn't change.
  if (res.status >= 500 && !readRefusal(res.status, err).answered && err?.error !== "no-host" && liveWorker) return at("no-answer");
  if (res.status === 403 && err?.error === "not-member" && liveWorker) return at("not-member");
  if (res.status === 404 && err?.error === "no-actor" && liveWorker) return at("missing");
  return undefined;
}
