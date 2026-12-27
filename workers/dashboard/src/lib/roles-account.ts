// The person's OS roles in their Alto account (workers/cloud/roles.ts), for Settings' Roles section: which app holds
// each one. Only Settings changes them; no app can.
import { accountResource } from "./account-resource";
import { loadAccount, onAccount } from "./cloud";
import type { RoleName, RolesState } from "./roles";

const roles = accountResource<RolesState>("roles");

export const loadRoles = roles.load;
export const onRolesChanged = roles.onChanged;

async function put(path: string, body: unknown): Promise<void> {
  await roles.call("repeatable", path, { method: "PUT", body: JSON.stringify(body) }).finally(() => roles.load(true));
}

/** Gives `role` to the app `did`, or with null back to Alto's own. Throws the cloud's refusal. */
export const setRoleHolder = (role: RoleName, did: string | null) => put("", { role, app: did });

/**
 * Tells whether an app holds the AI gateway role, now and as that may have changed, until the function it answers is
 * called. Nobody signed in: none does. While the account can't be read it tells nothing: what it said last stands.
 */
export function watchAiGateway(tell: (held: boolean) => void): () => void {
  let over = false;
  let user: string | null | undefined;
  const look = async (again = false) => {
    const account = await loadAccount();
    if (over || (account.status === "unavailable" && account.unreachable)) return;
    const now = account.status === "signed-in" ? account.user.id : null;
    // Someone else's roles were read before.
    again ||= user !== undefined && now !== user;
    user = now;
    const state = now ? await loadRoles(again) : null;
    if (!over && user === now && (state || !now)) tell(!!state?.holders["ai-gateway"]);
  };
  // Another device may have changed it since.
  const back = () => document.visibilityState === "visible" && void look(true);
  const off = [onRolesChanged(() => void look()), onAccount(() => void look())];
  document.addEventListener("visibilitychange", back);
  void look();
  return () => {
    over = true;
    for (const stop of off) stop();
    document.removeEventListener("visibilitychange", back);
  };
}
