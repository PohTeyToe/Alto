import { type DbatCloud, type DbatDeps } from "../../dbat";
import { guestIn } from "../../guest";
import type { Env, Ctx } from "../env";
import { sandboxesOf } from "../origins";
import { gatedSession, dbatSession, extraMembers } from "../sign-in/session";

/** DBAT's routes (dbat.ts), with this request's sign-in and the cloud's record. */
export function dbatDeps(request: Request, env: Env, ctx: Ctx, cloud: DbatCloud): DbatDeps {
  return {
    cloud,
    guest: {
      value: guestIn(request),
      mint: async (guest, requester, issuer) => (await env.CLOUD?.guestMint?.({ guest, requester, issuer })) ?? { ok: false, error: "login_required" },
    },
    sandboxes: sandboxesOf(env),
    members: extraMembers(env),
    session: async () => {
      // Signed out is no refusal here: the sign-in page sends them to sign in.
      const { session, setCookies, unsure, refusal: no } = await gatedSession(request, env, ctx);
      return { session: no ? null : dbatSession(session), setCookies, refusal: no, ...(unsure ? { unsure: true } : {}) };
    },
  };
}
