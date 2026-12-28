// The cookie of someone who makes drafts without an account (src/lib/guest.ts), the dashboard Worker's part: the page can't
// read it, and the cloud (workers/cloud/guest.ts), which signs and checks its value, gets it from here alone. It comes with
// their first draft, never with a visit.
//
//   __Host-alto_guest   the cloud's signed value; renewed as it is used, ended once an account has the drafts
//
// A sign-in and this cookie at once: the drafts go to the account first (claimFirst), so that no page has the account's
// token while a file it shows is still the guest's.
import { cookieOf } from "../cloud/cookies";
import { fromBase64 } from "./src/lib/swbn/keys";
import { GUEST_HEADER, GUEST_ID_HEADER, GUEST_SET_HEADER } from "./src/lib/cloud-headers";
import type { Requester } from "../cloud/dbat-record";

const GUEST_COOKIE = "__Host-alto_guest";
/** As long as the cloud takes its value (GUEST.cookieS), renewed long before. */
const GUEST_COOKIE_S = 48 * 3600;

/** The cloud's calls (workers/cloud/shell-entry.ts). A cloud from before them has none. */
export interface GuestCloud {
  guestMint?(input: { guest: string; requester: Requester; issuer: string }): Promise<{ ok: true; token: string; expires_in: number; set?: string } | { ok: false; error: "login_required" }>;
  guestSeen?(guest: string): Promise<void>;
}

/** The value in this request's cookie. */
export const guestIn = (request: Request): string | undefined => cookieOf(request.headers.get("cookie"), GUEST_COOKIE) || undefined;

export const guestCookie = (value: string): string => `${GUEST_COOKIE}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${value ? GUEST_COOKIE_S : 0}`;

/** The paths of the shell's own that a guest's cookie goes with, to the cloud. */
export const takesGuest = (pathname: string): boolean => pathname === "/api/cloud/token" || pathname === "/api/cloud/guest" || pathname.startsWith("/api/cloud/guest/");

/** The cloud's answer without the cookie's value, which only the browser's cookie jar gets. */
export function guestAnswer(res: Response): Response {
  const set = res.headers.get(GUEST_SET_HEADER);
  if (set === null) return res;
  const out = new Response(res.body, res);
  out.headers.delete(GUEST_SET_HEADER);
  out.headers.append("Set-Cookie", guestCookie(set));
  return out;
}

/** The answer that says who is signed in, naming the guest whose cookie came with the ask. Read here, not checked: the cloud checks it at each use. */
export function namingGuest(request: Request, res: Response): Response {
  const value = guestIn(request);
  const guest = value && idIn(value);
  if (!guest) return res;
  const out = new Response(res.body, res);
  out.headers.set(GUEST_ID_HEADER, guest);
  return out;
}
function idIn(value: string): string | undefined {
  try {
    const { sub } = JSON.parse(new TextDecoder().decode(fromBase64(value.split(".")[1]!))) as { sub?: unknown };
    return typeof sub === "string" && /^guest_[A-Za-z0-9_-]{1,64}$/.test(sub) ? sub : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Gives the drafts of this request's guest to the account it is signed in to, before that account's token is handed out: the
 * cookies to set. One that fails doesn't keep the person from their own files: it is asked again at the next.
 */
export async function claimFirst(request: Request, accessToken: string, cloud: { fetch(request: Request): Promise<Response> }): Promise<string[]> {
  const guest = guestIn(request);
  if (!guest) return [];
  try {
    const res = await cloud.fetch(new Request(new URL("/api/cloud/guest/claim", request.url), { method: "POST", headers: { Authorization: `Bearer ${accessToken}`, [GUEST_HEADER]: guest, "content-type": "application/json" }, body: "{}" }));
    await res.body?.cancel();
    const set = res.headers.get(GUEST_SET_HEADER);
    return set === null ? [] : [guestCookie(set)];
  } catch (e) {
    console.log(JSON.stringify({ src: "alto", event: "guest-claim-cut", error: e instanceof Error ? e.name : "unknown" }));
    return [];
  }
}
