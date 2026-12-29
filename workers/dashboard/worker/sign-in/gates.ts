import { membersOnly } from "../../members-only";
import { MEMBERS_ONLY } from "../../../cloud/identity/auth/auth";
import { discordGateOn } from "./discord-gate";
import { DISCORD_GATE, DISCORD_GATE_LISTED } from "../../../cloud/integrations/discord";
import type { Env, Ctx } from "../env";
import { forwardTo } from "../request";

/**
 * A sign-in refused as no member's now still reaches the cloud once, in the background: the cloud keeps what each
 * sign-in says of membership (workers/cloud/shell-entry.ts #person), and an agent's refresh is asked against that, so a
 * record from when they were one must not outlive this. The cloud's /me records it, then refuses it too.
 */
export function noteRefusedSignIn(request: Request, session: { accessToken: string }, env: Env, ctx: Ctx): void {
  if (!env.CLOUD) return;
  const noted = forwardTo(env.CLOUD, new URL("/api/cloud/me", request.url), { headers: { Authorization: `Bearer ${session.accessToken}`, ...gateHeaders(env) } });
  ctx.waitUntil(noted.then((r) => r.body?.cancel(), () => {}));
}

/**
 * For the cloud, on a sign-in only it sees (a CLI's, an agent's refresh, an Agentbase host's owner): with ALTO_MEMBERS_ONLY
 * it lets only members through (workers/cloud/identity/auth/auth.ts MEMBERS_ONLY), and with ALTO_DISCORD_GATE only those in Alto's
 * Discord (workers/cloud/integrations/discord.ts DISCORD_GATE) or named by ALTO_TEST_MEMBERS (DISCORD_GATE_LISTED).
 */
export const gateHeaders = (env: Env): Record<string, string> => {
  // As a header's value: one line of plain characters, whatever the secret was typed as (a line break in it would throw).
  const listed = (env.ALTO_TEST_MEMBERS ?? "").split(/[\s,]+/).filter((m) => /^[\x21-\x7e]+$/.test(m)).join(",");
  return {
    ...(membersOnly(env) ? { [MEMBERS_ONLY]: env.STORE_EXTRA_MEMBERS ?? "" } : {}),
    ...(discordGateOn(env) ? { [DISCORD_GATE]: "1", ...(listed ? { [DISCORD_GATE_LISTED]: listed } : {}) } : {}),
  };
};
